import { complete } from './nebius.js';
import { rest } from './store.js';

/**
 * The feedback agent. Every review (text, site, app) is read by the model, which notes what kind of
 * feedback it is, what part of HistaLog it's about and the change it suggests. Each one is emailed to
 * the team, and a daily round-up groups them into the few changes worth making next.
 */

export interface Triage {
  type: 'bug' | 'idea' | 'praise' | 'question' | 'other';
  area: string;
  summary: string;
  suggestion: string;
  priority: 'high' | 'medium' | 'low';
}

export interface StoredReview {
  id: number; at?: string; source: string; rating: number | null; body: string; show: boolean; kind?: string | null;
}

const SYSTEM = `You help a small team improve HistaLog, a histamine-intolerance diary used by text (iMessage, WhatsApp), a web app and an Android app.
Read one piece of user feedback and answer with JSON only:
{"type":"bug|idea|praise|question|other","area":"short product area, e.g. logging by text, insights, period tracking, sign-in, pricing, food guide","summary":"one plain sentence: what the person said","suggestion":"one concrete change the team could make, or 'none' for pure praise","priority":"high|medium|low"}
high = something is broken, blocks use, or is about data/privacy/deletion. Keep each field under 30 words. Never invent details.`;

export async function triage(r: Pick<StoredReview, 'body' | 'rating' | 'source' | 'kind'>): Promise<Triage | null> {
  try {
    const res = await complete(
      [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: `Channel: ${r.source}. Stars: ${r.rating ?? 'none'}. They marked it as: ${r.kind ?? 'not said'}.\nFeedback: """${r.body.slice(0, 1000)}"""` },
      ],
      { json: true, maxTokens: 400 },
    );
    const j = JSON.parse(res.text.replace(/^```(?:json)?|```$/g, '').trim());
    const pick = <T extends string>(v: unknown, ok: readonly T[], d: T): T => (ok.includes(v as T) ? (v as T) : d);
    return {
      type: pick(j.type, ['bug', 'idea', 'praise', 'question', 'other'] as const, 'other'),
      area: String(j.area ?? '').slice(0, 80),
      summary: String(j.summary ?? '').slice(0, 300),
      suggestion: String(j.suggestion ?? '').slice(0, 300),
      priority: pick(j.priority, ['high', 'medium', 'low'] as const, 'medium'),
    };
  } catch (e) {
    console.warn('triage failed:', (e as Error).message);
    return null;
  }
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const CHANNEL: Record<string, string> = { imessage: 'iMessage', whatsapp: 'WhatsApp', web: 'web tester', site: 'website', app: 'app' };

/** Email through Resend when RESEND_API_KEY and FEEDBACK_EMAIL_TO are set; otherwise a no-op that says so. */
export async function sendEmail(subject: string, html: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY?.trim();
  const to = process.env.FEEDBACK_EMAIL_TO?.trim();
  if (!key || !to) return false;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: process.env.FEEDBACK_EMAIL_FROM?.trim() || 'HistaLog feedback <onboarding@resend.dev>', to: to.split(',').map((x) => x.trim()), subject, html }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return true;
}

function reviewEmail(r: StoredReview, t: Triage | null): { subject: string; html: string } {
  const stars = r.rating ? `${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}` : 'no stars';
  const tag = t ? `${t.priority === 'high' ? '🔴' : t.type === 'praise' ? '💚' : '🟡'} ${t.type}` : 'feedback';
  return {
    subject: `HistaLog ${tag}: ${(t?.summary || r.body).slice(0, 70)}`,
    html: `<div style="font-family:system-ui,sans-serif;max-width:560px">
<p style="color:#666;margin:0">New ${esc(CHANNEL[r.source] ?? r.source)} review · ${stars}${r.kind ? ` · marked “${esc(r.kind)}”` : ''}${r.show ? ' · OK to quote' : ''}</p>
<blockquote style="border-left:3px solid #7B6CF6;margin:12px 0;padding:4px 12px;font-size:16px">${esc(r.body)}</blockquote>
${t ? `<p><b>Agent’s read</b> (${esc(t.type)}, ${esc(t.priority)} priority, ${esc(t.area)})<br>${esc(t.summary)}</p><p><b>Suggested change:</b> ${esc(t.suggestion)}</p>` : ''}
<p style="color:#999;font-size:12px">Review #${r.id}. No names or numbers are stored with reviews.</p></div>`,
  };
}

/** After a review is saved: agent notes → database, then email. Never throws. */
export async function processReview(r: StoredReview): Promise<{ ai: Triage | null; emailed: boolean }> {
  const ai = await triage(r);
  let emailed = false;
  try {
    const m = reviewEmail(r, ai);
    emailed = await sendEmail(m.subject, m.html);
  } catch (e) {
    console.warn('review email failed:', (e as Error).message);
  }
  await rest(`reviews?id=eq.${r.id}`, {
    method: 'PATCH', prefer: 'return=minimal',
    body: JSON.stringify({ ...(ai ? { ai } : {}), ...(emailed ? { emailed_at: new Date().toISOString() } : {}) }),
  }).catch((e: Error) => console.warn('review update failed:', e.message));
  return { ai, emailed };
}

/** Daily round-up: the last day's reviews grouped into themes and the next few changes worth making. */
export async function digest(hours = 24): Promise<{ count: number; text: string; emailed: boolean }> {
  const since = new Date(Date.now() - hours * 3600000).toISOString();
  const rows: (StoredReview & { ai: Triage | null })[] = (await rest(`reviews?select=id,at,source,rating,body,show,kind,ai&at=gte.${since}&order=at.asc&limit=300`)) ?? [];
  if (!rows.length) return { count: 0, text: 'No new reviews.', emailed: false };
  const list = rows.map((r) => `#${r.id} [${r.source}${r.rating ? `, ${r.rating}★` : ''}${r.kind ? `, ${r.kind}` : ''}] ${r.body}`).join('\n').slice(0, 12000);
  let text = '';
  try {
    const res = await complete(
      [
        { role: 'system', content: 'You are the product lead for HistaLog, a histamine-intolerance diary (texting, web app, Android app). From user reviews, write a short round-up in plain text: 1) one line on overall mood with the average stars, 2) "Themes" — up to 5 bullets, each with how many reviews and their #ids, 3) "Do next" — the 3 most valuable concrete changes, most important first, each one line with why. Under 220 words. Only use what the reviews say.' },
        { role: 'user', content: list },
      ],
      { maxTokens: 900 },
    );
    text = res.text;
  } catch (e) {
    text = `The agent couldn’t summarise just now (${(e as Error).message}). Reviews:\n${list}`;
  }
  const rated = rows.filter((r) => r.rating != null);
  const avg = rated.length ? (rated.reduce((a, r) => a + (r.rating ?? 0), 0) / rated.length).toFixed(1) : '–';
  let emailed = false;
  try {
    emailed = await sendEmail(`HistaLog daily feedback: ${rows.length} new review${rows.length === 1 ? '' : 's'}, ${avg}★`, `<div style="font-family:system-ui,sans-serif;max-width:600px;white-space:pre-wrap">${esc(text)}</div>`);
  } catch (e) {
    console.warn('digest email failed:', (e as Error).message);
  }
  return { count: rows.length, text, emailed };
}
