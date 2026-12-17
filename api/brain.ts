import { think } from '../lib/brain.js';
import { demoDiary } from '../lib/demo.js';
import { badgeText } from '../lib/nebius.js';
import { saveReview, saveTurn } from '../lib/store.js';
import { processReview } from '../lib/feedback.js';
import { applyToSession, readSession } from '../lib/session.js';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type', 'Cache-Control': 'no-store' };

export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: { ...CORS, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' } });
}

export function GET(): Response {
  return Response.json({
    how: 'POST {"text":"had pizza for lunch"} to try the same brain that answers iMessages. It starts from a sample diary. Send back the returned "session" with your next message and the diary builds up, like a real iMessage diary. Nothing is stored on the server.',
    examples: ['oats and blueberries for breakfast', 'itchy skin 6/10', 'can I have avocado?', "how's today?", 'my triggers'],
  }, { headers: CORS });
}

// Light per-instance limit so the public playground can't burn the model budget.
const hits = new Map<string, number[]>();
function limited(ip: string): boolean {
  const now = Date.now();
  const xs = (hits.get(ip) ?? []).filter((t) => now - t < 60000);
  xs.push(now);
  hits.set(ip, xs);
  if (hits.size > 5000) hits.clear();
  return xs.length > 15;
}

/** Judges' playground: the real iMessage brain on a sample week of logs, carried across messages by the client. Only the kind of turn and its timing are stored, for the activity feed; never the text. */
export async function POST(req: Request): Promise<Response> {
  const started = Date.now();
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';
  if (limited(ip)) return Response.json({ error: 'Slow down a little, then try again in a minute.' }, { status: 429, headers: CORS });
  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  const text = String(body.text ?? body.message ?? '').trim().slice(0, 500);
  if (!text) return Response.json({ error: 'Send {"text": "..."}' }, { status: 400, headers: CORS });
  const tz = typeof body.tz === 'string' && /^[A-Za-z_]+\/[A-Za-z_]+$/.test(body.tz) ? body.tz : 'Europe/London';
  const now = new Date();
  const demo = demoDiary(now, tz);
  const session = readSession(body.session) ?? { entries: demo.entries, triggers: [] };
  const res = await think({ text: /^start$/i.test(text) ? 'help' : text, now, tz, texter: { ...demo.texter, triggers: session.triggers }, entries: session.entries });
  const next = res.effects.some((e) => e.type === 'erase') ? { entries: demo.entries, triggers: [] } : applyToSession(session, res.effects);
  const latency = Date.now() - started;
  const t = res.telemetry;
  await saveTurn({
    who: 'web', inbound: '', outbound: '', intent: res.intent, latency_ms: latency,
    model: t?.model ?? null, llm_ms: t?.latencyMs ?? null, tokens_per_sec: t?.tokensPerSec ?? null, source: 'web',
  }).catch((e) => console.warn('saveTurn', e.message));
  for (const e of res.effects) if (e.type === 'review') await saveReview({ source: 'web', who: null, rating: e.rating, body: e.body, show: e.show }).then(processReview).catch((err) => console.warn('saveReview', err.message));
  return Response.json({
    reply: res.reply,
    intent: res.intent,
    would_save: res.effects.filter((e) => e.type === 'put').map((e) => (e.type === 'put' ? { kind: e.entry.kind, ...e.entry.data } : null)),
    session: next,
    latency_ms: latency,
    nebius: t ? { provider: t.provider, model: t.model, latency_ms: t.latencyMs, tokens_per_sec: t.tokensPerSec, completion_tokens: t.completionTokens, badge_text: badgeText(t) } : null,
  }, { headers: CORS });
}
