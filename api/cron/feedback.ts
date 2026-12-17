import { report } from '../../lib/aiFeedback.js';
import { digest, sendEmail } from '../../lib/feedback.js';

export const maxDuration = 60;

const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);

/** Daily: the feedback agent's round-up of reviews and of 👍/👎 on AI answers, emailed to the team. ?hours=168 for a week. */
export async function GET(req: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const hours = Math.min(24 * 30, Math.max(1, Number(new URL(req.url).searchParams.get('hours') ?? 24)));
  const reviews = await digest(hours);
  let answers: { total: number; down: number; helpful: number | null; analysis: string | null; emailed: boolean } | null = null;
  try {
    const r = await report(Math.max(1, Math.ceil(hours / 24)));
    let emailed = false;
    if (r.down > 0) {
      const head = `${r.total} ratings, ${r.helpful}% helpful. Reasons: ${Object.entries(r.reasons).map(([k, v]) => `${k} ${v}`).join(', ') || 'none given'}.`;
      emailed = await sendEmail(`HistaLog AI answers: ${r.down} thumbs down`, `<div style="font-family:system-ui,sans-serif;max-width:600px;white-space:pre-wrap">${esc(`${head}\n\n${r.analysis ?? ''}\n\nFeedback is people's opinion, not verified medical information.`)}</div>`).catch(() => false);
    }
    answers = { total: r.total, down: r.down, helpful: r.helpful, analysis: r.analysis, emailed };
  } catch (e) {
    console.warn('ai feedback report failed:', (e as Error).message);
  }
  return Response.json({ ...reviews, answers });
}
