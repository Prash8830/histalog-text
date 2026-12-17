import { report } from '../../lib/aiFeedback.js';

export const maxDuration = 60;

/** Admin only (Bearer CRON_SECRET): the 👍/👎 report with the AI's analysis. ?days=7 to narrow, ?analyse=0 to skip the AI. */
export async function GET(req: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return Response.json({ error: 'unauthorized' }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  const u = new URL(req.url);
  const days = Math.min(365, Math.max(1, Number(u.searchParams.get('days') ?? 30) || 30));
  try {
    return Response.json(await report(days, u.searchParams.get('analyse') !== '0'), { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 503 });
  }
}
