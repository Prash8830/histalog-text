import { parse, saveAiFeedback } from '../lib/aiFeedback.js';

/** 👍 / 👎 on an AI answer, from the app and the website. No name or id is sent or stored. */
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type', 'Cache-Control': 'no-store' };

export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: { ...CORS, 'Access-Control-Allow-Methods': 'POST, OPTIONS' } });
}

const hits = new Map<string, number[]>();
function limited(ip: string): boolean {
  const now = Date.now();
  const xs = (hits.get(ip) ?? []).filter((t) => now - t < 3600000);
  xs.push(now);
  hits.set(ip, xs);
  if (hits.size > 5000) hits.clear();
  return xs.length > 60;
}

export async function POST(req: Request): Promise<Response> {
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';
  if (limited(ip)) return Response.json({ error: 'Too many for now.' }, { status: 429, headers: CORS });
  let b: unknown = {};
  try { b = await req.json(); } catch { /* empty */ }
  const f = parse(b);
  if (!f) return Response.json({ error: 'Need a vote, the question and the answer.' }, { status: 400, headers: CORS });
  try {
    await saveAiFeedback(f);
  } catch (e) {
    console.error('ai_feedback', (e as Error).message);
    return Response.json({ error: 'Couldn’t save it just now.' }, { status: 503, headers: CORS });
  }
  return Response.json({ ok: true }, { headers: CORS });
}
