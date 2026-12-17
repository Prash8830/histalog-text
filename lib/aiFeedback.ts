import { complete } from './nebius.js';
import { rest } from './store.js';

/**
 * 👍 / 👎 on AI answers. Stored without any name, number or id: only the vote, the reasons,
 * an optional comment, and the question and answer with contact details stripped out.
 * Feedback is people's opinion of an answer, never a source of medical facts.
 */
export const REASONS = ['inaccurate', 'irrelevant', 'incomplete', 'unclear'] as const;
export type Reason = (typeof REASONS)[number];
export const REASON_LABEL: Record<Reason, string> = {
  inaccurate: 'Inaccurate information', irrelevant: 'Irrelevant response', incomplete: 'Incomplete information', unclear: 'Poor explanation',
};

export interface AiFeedback { vote: 'up' | 'down'; reasons: Reason[]; comment: string | null; question: string; answer: string; source: string; topic: string | null }

/** Takes out emails, phone numbers, links and long digit runs before anything is stored. */
export function scrub(s: string, max: number): string {
  return s
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/https?:\/\/\S+/g, '[link]')
    .replace(/\+?\d[\d\s().-]{7,}\d/g, '[number]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

const TOPICS: [string, RegExp][] = [
  ['food check', /\b(can i (eat|have|drink)|is .* (ok|safe|low|high)|histamine in|level)\b/i],
  ['meals', /\b(meal|recipe|breakfast|lunch|dinner|cook|snack)\b/i],
  ['symptoms', /\b(symptom|flare|itch|hive|rash|headache|migraine|bloat|flush|reaction)\b/i],
  ['eating out', /\b(restaurant|eating out|takeaway|order)\b/i],
  ['cycle', /\b(period|cycle|menstru|ovulat|luteal)\b/i],
  ['medication', /\b(dao|antihistamine|supplement|medic|pill|tablet)\b/i],
];
export const topicOf = (q: string) => TOPICS.find(([, re]) => re.test(q))?.[0] ?? 'other';

export function parse(b: any): AiFeedback | null {
  const vote = b?.vote === 'up' || b?.vote === 'down' ? b.vote : null;
  const question = scrub(String(b?.question ?? ''), 500);
  const answer = scrub(String(b?.answer ?? ''), 2000);
  if (!vote || !question || !answer) return null;
  const reasons = vote === 'down' && Array.isArray(b.reasons) ? [...new Set(b.reasons.filter((r: unknown) => REASONS.includes(r as Reason)))] as Reason[] : [];
  const comment = vote === 'down' && typeof b.comment === 'string' && b.comment.trim() ? scrub(b.comment, 500) : null;
  const source = ['app', 'site'].includes(b?.source) ? b.source : 'app';
  return { vote, reasons, comment, question, answer, source, topic: topicOf(question) };
}

export async function saveAiFeedback(f: AiFeedback): Promise<void> {
  await rest('ai_feedback', { method: 'POST', body: JSON.stringify(f) });
}

interface Row extends AiFeedback { id: number; at: string }

export interface Report {
  days: number; total: number; up: number; down: number; helpful: number | null;
  reasons: Record<string, number>; topics: { topic: string; total: number; down: number }[];
  recent: { at: string; topic: string | null; reasons: string[]; comment: string | null; question: string; answer: string }[];
  analysis: string | null;
}

/** Counts, reasons, weak topics, the latest 👎, and an AI read of what's going wrong. For the admin only. */
export async function report(days = 30, analyse = true): Promise<Report> {
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const rows: Row[] = (await rest(`ai_feedback?select=id,at,vote,reasons,comment,question,answer,source,topic&at=gte.${since}&order=at.desc&limit=2000`)) ?? [];
  const up = rows.filter((r) => r.vote === 'up').length;
  const downs = rows.filter((r) => r.vote === 'down');
  const reasons: Record<string, number> = {};
  for (const r of downs) for (const x of r.reasons ?? []) reasons[x] = (reasons[x] ?? 0) + 1;
  const byTopic = new Map<string, { total: number; down: number }>();
  for (const r of rows) {
    const t = byTopic.get(r.topic ?? 'other') ?? { total: 0, down: 0 };
    t.total++;
    if (r.vote === 'down') t.down++;
    byTopic.set(r.topic ?? 'other', t);
  }
  const out: Report = {
    days, total: rows.length, up, down: downs.length, helpful: rows.length ? Math.round((up / rows.length) * 100) : null, reasons,
    topics: [...byTopic.entries()].map(([topic, v]) => ({ topic, ...v })).sort((a, b) => b.down - a.down || b.total - a.total),
    recent: downs.slice(0, 25).map((r) => ({ at: r.at, topic: r.topic, reasons: r.reasons ?? [], comment: r.comment, question: r.question, answer: r.answer.slice(0, 400) })),
    analysis: null,
  };
  if (analyse && downs.length) {
    const list = downs.slice(0, 60).map((r, i) => `#${i + 1} [${r.topic}; ${(r.reasons ?? []).join(', ') || 'no reason'}]${r.comment ? ` comment: "${r.comment}"` : ''}\nQ: ${r.question}\nA: ${r.answer.slice(0, 500)}`).join('\n\n').slice(0, 14000);
    try {
      const res = await complete([
        { role: 'system', content: 'You review thumbs-down feedback on answers from HistaLog, a histamine-intolerance diary assistant. Write plain text, under 250 words, with three headings: "Recurring problems" (patterns with counts and #ids), "Misunderstood questions" (where the answer missed what was asked), "Knowledge gaps" (topics or foods the assistant handled poorly). End with "Fix first": the 3 most valuable changes. Important: user feedback is opinion, not verified medical information. Never state that a food or treatment is safe or unsafe because a user said so; where feedback disputes a health fact, say it must be checked against published sources (e.g. SIGHI list, peer-reviewed research) before changing anything.' },
        { role: 'user', content: list },
      ], { maxTokens: 900 });
      out.analysis = res.text.trim();
    } catch (e) {
      out.analysis = `The analysis couldn’t run just now (${(e as Error).message}).`;
    }
  }
  return out;
}
