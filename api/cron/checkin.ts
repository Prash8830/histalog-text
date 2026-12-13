import { checkinMessage, due } from '../../lib/checkin.js';
import { sendOnChannel } from '../../lib/whatsapp.js';
import { redact } from '../../lib/privacy.js';
import { diaryEntries, markNudged, remindable, saveTurn } from '../../lib/store.js';
import { addDays, localDate } from '../../lib/time.js';

export const maxDuration = 60;

/** Hourly: send each opted-in texter their check-in at their local hour. ?preview=1 lists what would go out, sends nothing. */
export async function GET(req: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const preview = new URL(req.url).searchParams.has('preview');
  const now = new Date();
  const out: { who: string; due: boolean; sent: boolean; text?: string; error?: string }[] = [];
  for (const t of await remindable()) {
    const tz = t.tz || 'Europe/London';
    const who = `u_${t.senderHash.slice(0, 6)}`;
    const isDue = due(t.remindHour, t.lastNudge, now, tz) || (preview && new URL(req.url).searchParams.has('all'));
    if (!isDue) { out.push({ who, due: false, sent: false }); continue; }
    try {
      const today = localDate(now, tz);
      const text = checkinMessage(await diaryEntries(t.diaryId, addDays(today, -180)), now, tz);
      if (preview) { out.push({ who, due: true, sent: false, text: text ?? '(skipped: logged recently)' }); continue; }
      if (text) {
        await sendOnChannel(t.chatId!, text);
        await saveTurn({ who, inbound: '(evening check-in, sent by HistaLog)', outbound: redact(text), intent: 'checkin', latency_ms: 0, model: null, llm_ms: null, tokens_per_sec: null, source: 'imessage' }).catch(() => {});
      }
      await markNudged(t.senderHash, today);
      out.push({ who, due: true, sent: !!text });
    } catch (e) {
      out.push({ who, due: true, sent: false, error: (e as Error).message.slice(0, 120) });
    }
  }
  return Response.json({ at: now.toISOString(), preview, count: out.length, results: out }, { headers: { 'Cache-Control': 'no-store' } });
}
