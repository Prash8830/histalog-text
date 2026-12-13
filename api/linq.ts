import { randomUUID } from 'node:crypto';
import { waitUntil } from '@vercel/functions';
import { handleInbound } from '../lib/conversation.js';
import { markRead, sendText, startTyping, verifyWebhook } from '../lib/linq.js';

export const maxDuration = 30;

/** Linq webhook: verify (Standard Webhooks, 300 s window), answer 200 at once, do the work right after. */
export async function POST(req: Request): Promise<Response> {
  const raw = await req.text();
  const check = verifyWebhook(raw, req.headers);
  if (!check.ok) return Response.json({ error: check.why }, { status: 401 });
  let evt: any;
  try { evt = JSON.parse(raw); } catch { return Response.json({ error: 'bad json' }, { status: 400 }); }
  if (evt?.event_type !== 'message.received') return Response.json({ ok: true, ignored: evt?.event_type ?? null });
  waitUntil(handle(evt, Date.now()).catch((e) => console.error('linq handle failed:', e?.message ?? e)));
  return Response.json({ ok: true });
}

export function GET(): Response {
  return Response.json({ ok: true, hint: 'Linq posts message.received events here.' });
}

async function handle(evt: any, started: number): Promise<void> {
  const d = evt.data ?? {};
  const chatId: string | undefined = d.chat?.id ?? d.chat_id;
  const sender: string | undefined = d.sender_handle?.handle ?? d.from ?? d.from_handle?.handle;
  if (!chatId || !sender || d.sender_handle?.is_me || d.direction === 'outbound') return;
  const text = (Array.isArray(d.parts) ? d.parts : [])
    .filter((p: any) => p?.type === 'text' && typeof p.value === 'string')
    .map((p: any) => p.value)
    .join('\n')
    .trim();
  await handleInbound({
    channel: 'imessage', eventId: String(evt.event_id ?? d.id ?? randomUUID()), chatId, sender, text,
    send: (t) => sendText(chatId, t),
    seen: () => { void markRead(chatId); void startTyping(chatId); },
  }, started);
}
