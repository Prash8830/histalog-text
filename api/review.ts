import { processReview } from '../lib/feedback.js';
import { reviewStats, saveReview } from '../lib/store.js';

export const maxDuration = 30;

/** Reviews from the website form and the HistaLog app. Texts use "REVIEW 5 …" and land in the same table. */
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type', 'Cache-Control': 'no-store' };

export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: { ...CORS, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' } });
}

/** Live numbers for the site: how many reviews, average stars, by channel, and quotes people agreed to share. */
export async function GET(): Promise<Response> {
  try {
    return Response.json(await reviewStats(), { headers: { ...CORS, 'Cache-Control': 'public, max-age=30' } });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 503, headers: CORS });
  }
}

const hits = new Map<string, number[]>();
function limited(ip: string): boolean {
  const now = Date.now();
  const xs = (hits.get(ip) ?? []).filter((t) => now - t < 3600000);
  xs.push(now);
  hits.set(ip, xs);
  if (hits.size > 5000) hits.clear();
  return xs.length > 6;
}

export async function POST(req: Request): Promise<Response> {
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';
  if (limited(ip)) return Response.json({ error: 'Thanks! That’s plenty of reviews from here for now.' }, { status: 429, headers: CORS });
  let b: any = {};
  try { b = await req.json(); } catch { /* empty */ }
  const body = String(b.body ?? b.text ?? '').trim().slice(0, 1000);
  if (body.length < 3) return Response.json({ error: 'Write a few words, please.' }, { status: 400, headers: CORS });
  const r = Number(b.rating);
  const rating = Number.isInteger(r) && r >= 1 && r <= 5 ? r : null;
  const source = b.source === 'app' ? 'app' : 'site';
  const who = typeof b.who === 'string' && /^[a-z0-9_-]{6,64}$/i.test(b.who) ? b.who : null;
  const kind = ['fix', 'idea', 'love'].includes(b.kind) ? b.kind : null;
  let saved;
  try {
    saved = await saveReview({ source, who, rating, body, show: b.show === true, kind });
  } catch (e) {
    console.error('saveReview', (e as Error).message);
    return Response.json({ error: 'Couldn’t save it just now. Please try again in a minute.' }, { status: 503, headers: CORS });
  }
  // The feedback agent reads it and emails the team; the person doesn't wait long for it.
  await Promise.race([processReview(saved), new Promise((r) => setTimeout(r, 9000))]);
  return Response.json({ ok: true, reply: `🙏 Thank you${rating ? ` for the ${rating}/5` : ''}! We read every review.` }, { headers: CORS });
}
