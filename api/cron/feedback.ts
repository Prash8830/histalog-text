import { digest } from '../../lib/feedback.js';

export const maxDuration = 60;

/** Daily: the feedback agent's round-up of the last day's reviews, emailed to the team. ?hours=168 for a week. */
export async function GET(req: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const hours = Math.min(24 * 30, Math.max(1, Number(new URL(req.url).searchParams.get('hours') ?? 24)));
  return Response.json(await digest(hours));
}
