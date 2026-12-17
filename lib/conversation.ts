import { randomUUID } from 'node:crypto';
import { think, type Texter } from './brain.js';
import { senderHash, trackShipmasUser } from './privacy.js';
import { processReview } from './feedback.js';
import { apply, notePeople, claimEvent, diaryEntries, getTexter, redeemInvite, eraseTrail, saveReview, saveTurn } from './store.js';
import { addDays, localDate, tzFor } from './time.js';

/** What a messaging channel needs to provide; the brain and the diary are the same for all of them. */
export interface Inbound {
  channel: 'imessage' | 'whatsapp';
  eventId: string;
  chatId: string;
  /** The person's address. Phone numbers are normalised, so the same number is one diary on every channel. */
  sender: string;
  text: string;
  send: (text: string) => Promise<void>;
  /** Read receipt and typing indicator, best effort. */
  seen: () => void;
}

/** "447700900123" (WhatsApp) and "+447700900123" (iMessage) are the same person. */
export function normaliseSender(s: string): string {
  const t = s.trim();
  return /^\d{7,15}$/.test(t) ? `+${t}` : t;
}

export async function handleInbound(m: Inbound, started = Date.now()): Promise<void> {
  if (!(await claimEvent(`${m.channel === 'imessage' ? '' : `${m.channel}:`}${m.eventId}`))) return; // duplicate delivery
  m.seen();
  const sender = normaliseSender(m.sender);
  const tracked = trackShipmasUser(sender);
  const hash = senderHash(sender);
  const tz = tzFor(sender);
  const now = new Date();
  const existing = await getTexter(hash);
  const texter: Texter = existing ?? { senderHash: hash, chatId: m.chatId, diaryId: randomUUID(), linked: false, consentAt: null, stoppedAt: null, triggers: [] };
  const consented = !!texter.consentAt && !texter.stoppedAt;

  let reply: string;
  let intent: string;
  let telemetry = null as Awaited<ReturnType<typeof think>>['telemetry'];
  let effects: Awaited<ReturnType<typeof think>>['effects'] = [];
  if (!m.text) {
    reply = 'I can only read text for now 🙂 Tell me in words what you ate or how you feel.';
    intent = 'non_text';
  } else {
    const entries = consented ? await diaryEntries(texter.diaryId, addDays(localDate(now, tz), -180)) : [];
    const r = await think({ text: m.text, now, tz, texter: { ...texter }, entries, linkDiary: redeemInvite });
    ({ reply, intent, telemetry, effects } = r);
  }

  const saveNeeded = effects.length > 0 && (consented || effects.some((e) => e.type === 'texter' || e.type === 'erase'));
  const results = await Promise.allSettled([
    m.send(reply),
    saveNeeded && (existing || !effects.some((e) => e.type === 'erase')) ? apply(texter, effects, { chatId: m.chatId, tz }) : Promise.resolve(),
  ]);
  results.forEach((r) => r.status === 'rejected' && console.error('step failed:', (r.reason as Error)?.message));
  const who = `u_${hash.slice(0, 6)}`;
  const erased = effects.some((e) => e.type === 'erase');
  // DELETE wipes their usage rows and reviews too; this turn is then saved with no id at all.
  if (erased) await eraseTrail(who).catch((err) => console.error('erase trail failed:', (err as Error).message));
  else if (m.channel === 'imessage' || m.channel === 'whatsapp') await notePeople([{ key: who, channel: m.channel }]).catch(() => {});
  await Promise.allSettled([
    saveTurn({
      // Real people's messages are health data: keep only what kind of turn it was and how fast, never the words.
      who: erased ? null : who, inbound: '', outbound: '', intent, latency_ms: Date.now() - started,
      model: telemetry?.model ?? null, llm_ms: telemetry?.latencyMs ?? null, tokens_per_sec: telemetry?.tokensPerSec ?? null, source: m.channel,
    }),
    tracked,
    // Reviews are kept on any channel, even before START: the words and stars only, with the hashed sender, never the number.
    ...effects.flatMap((e) => (e.type === 'review' ? [saveReview({ source: m.channel, who, rating: e.rating, body: e.body, show: e.show }).then(processReview)] : [])),
  ]);
}
