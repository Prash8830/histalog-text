import { randomUUID } from 'node:crypto';
import { sendText as sendImessage } from './linq.js';

/** Linq's WhatsApp API (a separate host and key from the iMessage one). */
const API = 'https://whatsapp.messages.api.linqapp.com/v1';
const auth = () => ({ Authorization: `Bearer ${process.env.LINQ_WHATSAPP_API_KEY || ''}`, 'Content-Type': 'application/json' });
/** WhatsApp chats are stored with this prefix, so check-ins go back on the same channel. */
export const WA = 'wa:';
export const waConfigured = () => !!process.env.LINQ_WHATSAPP_API_KEY;

/** WhatsApp caps a text at 4096 characters; split on paragraph breaks so nothing is cut mid-line. */
export function chunks(text: string, max = 4000): string[] {
  if (text.length <= max) return [text];
  const out: string[] = [];
  let cur = '';
  for (const para of text.split('\n\n')) {
    const next = cur ? `${cur}\n\n${para}` : para;
    if (next.length <= max) { cur = next; continue; }
    if (cur) out.push(cur);
    cur = para.slice(0, max);
  }
  if (cur) out.push(cur);
  return out;
}

export async function sendWhatsApp(chatId: string, text: string, key: string = randomUUID()): Promise<void> {
  const parts = chunks(text);
  for (let i = 0; i < parts.length; i++) {
    const res = await fetch(`${API}/chats/${encodeURIComponent(chatId)}/messages`, {
      method: 'POST',
      headers: { ...auth(), 'Idempotency-Key': `${key}:${i}` },
      body: JSON.stringify({ parts: [{ type: 'text', body: parts[i] }] }),
      signal: AbortSignal.timeout(8000),
    });
    // 422 with code 2036: the 24-hour customer window is closed, so only an approved template could be sent.
    if (!res.ok) throw new Error(`Linq WhatsApp send ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
}

/** Read receipt plus typing indicator. 409 just means nothing was unread. */
export async function seenWhatsApp(chatId: string): Promise<void> {
  await fetch(`${API}/chats/${encodeURIComponent(chatId)}/read`, { method: 'POST', headers: auth(), body: JSON.stringify({ typing: true }), signal: AbortSignal.timeout(2500) }).catch(() => {});
}

/** Sends on whichever channel the stored chat id belongs to. */
export function sendOnChannel(storedChatId: string, text: string): Promise<void> {
  return storedChatId.startsWith(WA) ? sendWhatsApp(storedChatId.slice(WA.length), text) : sendImessage(storedChatId, text);
}

/** The text of an inbound WhatsApp message.received event, or null when it isn't one we answer. */
export function readWhatsAppEvent(evt: any): { eventId: string; chatId: string; sender: string; text: string } | null {
  if (evt?.type !== 'message.received') return null;
  const d = evt.data ?? {};
  const msg = d.message ?? {};
  if (msg.direction && msg.direction !== 'inbound') return null;
  const chatId = d.chat_id ?? msg.chat_id;
  const sender = d.customer;
  if (!chatId || !sender || !evt.id) return null;
  const text = (Array.isArray(msg.parts) ? msg.parts : [])
    .filter((p: any) => p?.type === 'text' && typeof p.body === 'string')
    .map((p: any) => p.body)
    .join('\n')
    .trim();
  return { eventId: String(evt.id), chatId: String(chatId), sender: String(sender), text };
}
