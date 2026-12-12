import { createHmac, timingSafeEqual } from 'node:crypto';

/** Private, expiring link token for one diary: base64url(diaryId.exp).sig — no account, no login. */
const key = () => process.env.SENDER_SALT || 'dev-only-salt';
const b64 = (s: string) => Buffer.from(s).toString('base64url');
const sig = (p: string) => createHmac('sha256', key()).update(`report:${p}`).digest('base64url').slice(0, 32);

export function reportToken(diaryId: string, now = Date.now(), days = 7): string {
  const p = b64(`${diaryId}.${Math.floor(now / 1000) + days * 86400}`);
  return `${p}.${sig(p)}`;
}

export function readReportToken(t: string, now = Date.now()): string | null {
  const [p, s] = String(t ?? '').split('.');
  if (!p || !s) return null;
  const want = sig(p);
  if (s.length !== want.length || !timingSafeEqual(Buffer.from(s), Buffer.from(want))) return null;
  const [diaryId, exp] = Buffer.from(p, 'base64url').toString().split('.');
  if (!diaryId || !(Number(exp) * 1000 > now)) return null;
  return diaryId;
}
