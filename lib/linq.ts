import { createHmac, timingSafeEqual } from 'node:crypto';

const API = 'https://api.linqapp.com/api/partner/v3';
const auth = () => ({ Authorization: `Bearer ${process.env.LINQ_API_KEY || ''}`, 'Content-Type': 'application/json' });

/** Standard Webhooks check: v1 HMAC-SHA256 over "id.timestamp.body", within a 300 s window. */
export function verifyWebhook(rawBody: string, headers: Headers, secret = process.env.LINQ_WEBHOOK_SECRET || '', nowSec = Math.floor(Date.now() / 1000)): { ok: boolean; why?: string } {
  const id = headers.get('webhook-id');
  const ts = headers.get('webhook-timestamp');
  const sig = headers.get('webhook-signature');
  if (!secret) return { ok: false, why: 'no secret configured' };
  if (!id || !ts || !sig) return { ok: false, why: 'missing signature headers' };
  const t = Number(ts);
  if (!Number.isFinite(t) || Math.abs(nowSec - t) > 300) return { ok: false, why: 'timestamp outside 300 s window' };
  const key = Buffer.from(secret.startsWith('whsec_') ? secret.slice(6) : secret, 'base64');
  const expected = createHmac('sha256', key).update(`${id}.${ts}.${rawBody}`).digest();
  const ok = sig.split(' ').some((s) => {
    if (!s.startsWith('v1,')) return false;
    const got = Buffer.from(s.slice(3), 'base64');
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
  return ok ? { ok } : { ok: false, why: 'bad signature' };
}

export async function startTyping(chatId: string): Promise<void> {
  await fetch(`${API}/chats/${chatId}/typing`, { method: 'POST', headers: auth(), signal: AbortSignal.timeout(2500) }).catch(() => {});
}

export async function sendText(chatId: string, text: string): Promise<void> {
  const res = await fetch(`${API}/chats/${chatId}/messages`, {
    method: 'POST',
    headers: auth(),
    body: JSON.stringify({ message: { parts: [{ type: 'text', value: text.slice(0, 9000) }] } }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Linq send ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

export async function markRead(chatId: string): Promise<void> {
  await fetch(`${API}/chats/${chatId}/read`, { method: 'POST', headers: auth(), signal: AbortSignal.timeout(2500) }).catch(() => {});
}
