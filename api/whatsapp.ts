import { waitUntil } from '@vercel/functions';
import { handleInbound } from '../lib/conversation.js';
import { verifyWebhook } from '../lib/linq.js';
import { readWhatsAppEvent, seenWhatsApp, sendWhatsApp, WA } from '../lib/whatsapp.js';

export const maxDuration = 30;

/** Linq WhatsApp webhook: same Standard Webhooks check as iMessage, with its own signing secret. */
export async function POST(req: Request): Promise<Response> {
  const raw = await req.text();
  const check = verifyWebhook(raw, req.headers, process.env.LINQ_WHATSAPP_WEBHOOK_SECRET || '');
  if (!check.ok) return Response.json({ error: check.why }, { status: 401 });
  let evt: any;
  try { evt = JSON.parse(raw); } catch { return Response.json({ error: 'bad json' }, { status: 400 }); }
  const m = readWhatsAppEvent(evt);
  if (!m) return Response.json({ ok: true, ignored: evt?.type ?? null });
  const started = Date.now();
  waitUntil(handleInbound({
    channel: 'whatsapp', eventId: m.eventId, chatId: `${WA}${m.chatId}`, sender: m.sender, text: m.text,
    send: (t) => sendWhatsApp(m.chatId, t, `reply:${m.eventId}`),
    seen: () => void seenWhatsApp(m.chatId),
  }, started).catch((e) => console.error('whatsapp handle failed:', e?.message ?? e)));
  return Response.json({ ok: true });
}

export function GET(): Response {
  return Response.json({ ok: true, hint: 'Linq WhatsApp posts message.received events here.' });
}
