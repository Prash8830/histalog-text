import { randomUUID } from 'node:crypto';
import { waitUntil } from '@vercel/functions';
import { think, type Texter } from '../lib/brain.js';
import { markRead, sendText, startTyping, verifyWebhook } from '../lib/linq.js';
import { redact, senderHash, trackShipmasUser } from '../lib/privacy.js';
import { apply, claimEvent, diaryEntries, getTexter, redeemInvite, saveTurn } from '../lib/store.js';
import { addDays, localDate, tzFor } from '../lib/time.js';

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
  if (!(await claimEvent(String(evt.event_id ?? d.id ?? randomUUID())))) return; // duplicate delivery

  const text = (Array.isArray(d.parts) ? d.parts : [])
    .filter((p: any) => p?.type === 'text' && typeof p.value === 'string')
    .map((p: any) => p.value)
    .join('\n')
    .trim();
  void markRead(chatId);
  void startTyping(chatId);
  const tracked = trackShipmasUser(sender);

  const hash = senderHash(sender);
  const tz = tzFor(sender);
  const now = new Date();
  const existing = await getTexter(hash);
  const texter: Texter = existing ?? { senderHash: hash, chatId, diaryId: randomUUID(), linked: false, consentAt: null, stoppedAt: null, triggers: [] };
  const consented = !!texter.consentAt && !texter.stoppedAt;

  let reply: string;
  let intent: string;
  let telemetry = null as Awaited<ReturnType<typeof think>>['telemetry'];
  let effects: Awaited<ReturnType<typeof think>>['effects'] = [];
  if (!text) {
    reply = 'I can only read text for now 🙂 Tell me in words what you ate or how you feel.';
    intent = 'non_text';
  } else {
    const entries = consented ? await diaryEntries(texter.diaryId, addDays(localDate(now, tz), -180)) : [];
    const r = await think({ text, now, tz, texter: { ...texter }, entries, linkDiary: redeemInvite });
    ({ reply, intent, telemetry, effects } = r);
  }

  const saveNeeded = effects.length > 0 && (consented || effects.some((e) => e.type === 'texter' || e.type === 'erase'));
  const results = await Promise.allSettled([
    sendText(chatId, reply),
    saveNeeded && (existing || !effects.some((e) => e.type === 'erase')) ? apply(texter, effects, { chatId, tz }) : Promise.resolve(),
  ]);
  results.forEach((r) => r.status === 'rejected' && console.error('step failed:', (r.reason as Error)?.message));
  const latency = Date.now() - started;
  await Promise.allSettled([
    saveTurn({
      who: `u_${hash.slice(0, 6)}`, inbound: redact(text || '[attachment]'), outbound: redact(reply), intent, latency_ms: latency,
      model: telemetry?.model ?? null, llm_ms: telemetry?.latencyMs ?? null, tokens_per_sec: telemetry?.tokensPerSec ?? null, source: 'imessage',
    }),
    tracked,
  ]);
}
