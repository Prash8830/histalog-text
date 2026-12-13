import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { think, triggerStats, bucketFor, type Texter } from '../lib/brain.js';
import { EMPTY, fallback, normalise, type Parsed } from '../lib/parse.js';
import { demoDiary } from '../lib/demo.js';
import { verifyWebhook } from '../lib/linq.js';
import { redact } from '../lib/privacy.js';
import { tzFor, localDate } from '../lib/time.js';

const now = new Date('2026-12-12T14:00:00Z');
const tz = 'Europe/London';
const me = (): Texter => ({ senderHash: 'x', chatId: 'c', diaryId: 'd', linked: false, consentAt: '2026-12-01T00:00:00Z', stoppedAt: null, triggers: [] });
const stub = (p: Partial<Parsed>) => async () => ({ parsed: { ...EMPTY, ...p }, telemetry: null });

test('START gives consent and the welcome', async () => {
  const r = await think({ text: 'START', now, tz, texter: null, entries: [] });
  assert.equal(r.intent, 'start');
  assert.ok(r.reply.includes('HistaLog'));
  assert.deepEqual(r.effects[0], { type: 'texter', patch: { consentAt: now.toISOString(), stoppedAt: null } });
});

test('nothing is saved before START', async () => {
  const r = await think({ text: 'had pizza', now, tz, texter: null, entries: [], parser: stub({}) });
  assert.equal(r.intent, 'intro');
  assert.equal(r.effects.length, 0);
});

test('meal is logged with histamine warning and bucket', async () => {
  const r = await think({ text: 'pizza for lunch', now, tz, texter: me(), entries: [], parser: stub({ meals: [{ name: 'pizza', ingredients: ['tomato', 'aged cheese', 'bread'], minutesAgo: 0, type: 'lunch', leftover: false }] }) });
  assert.equal(r.intent, 'meal');
  assert.match(r.reply, /Logged lunch at 2:00pm: Pizza/);
  assert.match(r.reply, /Tomato and aged cheese are often listed as high in histamine/);
  assert.match(r.reply, /Bucket today: 7 of 10/);
  const put = r.effects.find((e) => e.type === 'put');
  assert.ok(put && put.type === 'put' && put.entry.kind === 'meal' && put.entry.data.meal === 'lunch' && put.entry.date === '2026-12-12');
});

test('symptom links back to the risky meal and personal history', async () => {
  const demo = demoDiary(now, tz);
  const r = await think({ text: 'itchy 6', now: new Date('2026-12-12T15:30:00Z'), tz, texter: me(), entries: demo.entries, parser: stub({ symptoms: [{ label: 'Itching', severity: 6, areas: [], minutesAgo: 0 }], meals: [] }) });
  assert.match(r.reply, /Logged itching, 6 out of 10,/);
  assert.ok(r.effects.some((e) => e.type === 'put' && e.entry.kind === 'symptom' && e.entry.value === 6));
});

test('a bare number updates the last symptom', async () => {
  const entries = [{ uid: 's1', kind: 'symptom', date: '2026-12-12', ts: '2026-12-12T13:30:00Z', value: 5, data: { label: 'Itching', severity: 5, guessed: true, via: 'text' } }];
  const r = await think({ text: '8', now, tz, texter: me(), entries });
  assert.equal(r.intent, 'severity');
  const e = r.effects[0];
  assert.ok(e.type === 'put' && e.uid === 's1' && e.entry.value === 8);
});

test('can I have avocado', async () => {
  const r = await think({ text: 'can I have avocado?', now, tz, texter: me(), entries: [], parser: stub({ ask: [{ food: 'avocado', ingredients: [] }] }) });
  assert.match(r.reply, /🔴 Avocado is often listed as high in histamine/);
  assert.match(r.reply, /Gentler swap/);
  const ok = await think({ text: 'can I have rice', now, tz, texter: me(), entries: [], parser: stub({ ask: [{ food: 'rice', ingredients: [] }] }) });
  assert.match(ok.reply, /🟢 Rice is/);
});

test('trigger report finds tomato in the sample week', async () => {
  const demo = demoDiary(now, tz);
  const s = triggerStats(demo.entries).stats.find((x) => x.food === 'tomato');
  assert.ok(s && s.eaten === 3 && s.followed === 3);
  const r = await think({ text: 'my triggers', now, tz, texter: me(), entries: demo.entries, parser: stub({ triggers: true }) });
  assert.match(r.reply, /tomato: 3 of 3 times/);
  assert.match(r.reply, /No flares after these so far/);
});

test('STOP, DELETE, UNDO', async () => {
  assert.equal((await think({ text: 'stop', now, tz, texter: me(), entries: [] })).intent, 'stop');
  assert.deepEqual((await think({ text: 'DELETE', now, tz, texter: me(), entries: [] })).effects, [{ type: 'erase' }]);
  const u = await think({ text: 'undo', now, tz, texter: me(), entries: [{ uid: 'm1', kind: 'meal', date: '2026-12-12', ts: '2026-12-12T12:00:00Z', value: null, data: { name: 'Pizza', via: 'text' } }] });
  assert.deepEqual(u.effects, [{ type: 'delete', uid: 'm1' }]);
});

test('emergency words get urgent advice first', async () => {
  const r = await think({ text: 'my throat is swelling', now, tz, texter: me(), entries: [], parser: stub({ symptoms: [{ label: 'Swelling', severity: 9, areas: ['throat'], minutesAgo: 0 }] }) });
  assert.ok(r.reply.startsWith('⚠️'));
});

test('LINK with a bad code explains how to get one', async () => {
  const r = await think({ text: 'LINK ABCD2345', now, tz, texter: me(), entries: [], linkDiary: async () => null });
  assert.equal(r.intent, 'link_failed');
  const ok = await think({ text: 'link abcd-2345', now, tz, texter: me(), entries: [], linkDiary: async (c) => (c === 'ABCD2345' ? 'diary-2' : null) });
  assert.deepEqual(ok.effects, [{ type: 'link', diaryId: 'diary-2' }]);
});

test('a first-time texter sending LINK + code from the app is signed up and linked', async () => {
  const fresh: Texter = { ...me(), consentAt: null };
  const r = await think({ text: 'LINK 23R2R7EP', now, tz, texter: fresh, entries: [], linkDiary: async (c) => (c === '23R2R7EP' ? 'app-diary' : null) });
  assert.equal(r.intent, 'link');
  assert.ok(r.effects.some((e) => e.type === 'texter' && !!e.patch.consentAt));
  assert.ok(r.effects.some((e) => e.type === 'link' && e.diaryId === 'app-diary'));
  assert.ok(r.reply.startsWith('🔗 Connected'));
});

test('fallback parser when the model is down', () => {
  assert.equal(fallback('can I have prawns?').ask[0].food, 'prawns');
  const f = fallback('had chicken and rice for dinner');
  assert.equal(f.meals[0].type, 'dinner');
  assert.deepEqual(f.meals[0].ingredients, ['chicken', 'rice']);
  assert.equal(fallback('really itchy 7').symptoms[0].severity, 7);
});

test('normalise clamps model output', () => {
  const p = normalise({ meals: [{ name: 'x', ingredients: ['A'], minutes_ago: -5, type: 'brunch' }], symptoms: [{ label: 'itch', severity: 42 }], ask: ['Mango'] });
  assert.equal(p.meals[0].minutesAgo, 0);
  assert.equal(p.meals[0].type, null);
  assert.equal(p.symptoms[0].severity, 10);
  assert.deepEqual(p.ask, [{ food: 'mango', ingredients: [] }]);
});

test('webhook signature: valid, tampered, replayed', () => {
  const secret = 'whsec_' + Buffer.from('0123456789abcdef0123456789abcdef').toString('base64');
  const body = '{"event_type":"message.received"}';
  const ts = '1765540000';
  const sig = createHmac('sha256', Buffer.from(secret.slice(6), 'base64')).update(`evt_1.${ts}.${body}`).digest('base64');
  const h = new Headers({ 'webhook-id': 'evt_1', 'webhook-timestamp': ts, 'webhook-signature': `v1,${sig}` });
  assert.ok(verifyWebhook(body, h, secret, 1765540100).ok);
  assert.equal(verifyWebhook(body + ' ', h, secret, 1765540100).ok, false);
  assert.equal(verifyWebhook(body, h, secret, 1765540000 + 301).why, 'timestamp outside 300 s window');
});

test('redaction removes numbers, emails, names and codes', () => {
  const s = redact('my name is Priya, +44 7700 900123, p@x.com, LINK ABCD2345');
  assert.ok(!/Priya|7700|p@x|ABCD2345/.test(s), s);
});

test('time zones and bucket', () => {
  assert.equal(tzFor('+447700900123'), 'Europe/London');
  assert.equal(tzFor('+13105551234'), 'America/Los_Angeles');
  assert.equal(tzFor('+919876543210'), 'Asia/Kolkata');
  assert.equal(localDate(new Date('2026-12-12T23:30:00Z'), 'Asia/Kolkata'), '2026-12-13');
  assert.equal(bucketFor([{ uid: '1', kind: 'meal', date: 'd', ts: 't', value: null, data: { ingredients: ['tomato', 'rice'] } }], 'd'), 3);
});

import { applyToSession, readSession } from '../lib/session.js';

test('playground session carries the diary across messages', async () => {
  const demo = demoDiary(now, tz);
  let s = readSession({ entries: demo.entries, triggers: [] })!;
  assert.equal(s.entries.length, demo.entries.length);
  const before = bucketFor(s.entries, '2026-12-12');
  const r1 = await think({ text: 'pizza', now, tz, texter: me(), entries: s.entries, parser: stub({ meals: [{ name: 'pizza', ingredients: ['tomato', 'aged cheese', 'bread'], minutesAgo: 0, type: 'lunch', leftover: false }] }) });
  s = applyToSession(s, r1.effects);
  assert.ok(bucketFor(s.entries, '2026-12-12') > before);
  const r2 = await think({ text: 'undo', now, tz, texter: me(), entries: s.entries });
  s = applyToSession(s, r2.effects);
  assert.equal(bucketFor(s.entries, '2026-12-12'), before);
  s = applyToSession(s, [{ type: 'texter', patch: { triggers: ['peanut'] } }]);
  assert.deepEqual(s.triggers, ['peanut']);
});

test('readSession rejects junk', () => {
  assert.equal(readSession(null), null);
  assert.equal(readSession({ entries: 'x' }), null);
  const s = readSession({ entries: [{ uid: 'a', kind: 'evil', date: '2026-12-12', ts: 'x', value: 1, data: {} }, { uid: 'b', kind: 'meal', date: '2026-12-12', ts: '2026-12-12T10:00:00Z', value: null, data: { name: 'x' } }] })!;
  assert.deepEqual(s.entries.map((e) => e.uid), ['b']);
});

test('a risky drink is flagged even when the model lists other ingredients', async () => {
  const r = await think({ text: 'red wine', now, tz, texter: me(), entries: [], parser: stub({ meals: [{ name: 'red wine', ingredients: ['grapes'], minutesAgo: 0, type: 'drink', leftover: false }] }) });
  assert.match(r.reply, /Wine is often listed as high in histamine/);
  assert.match(r.reply, /Bucket today: 4 of 10/);
  const c = await think({ text: 'curry', now, tz, texter: me(), entries: [], parser: stub({ meals: [{ name: 'curry', ingredients: ['chicken', 'coconut milk'], minutesAgo: 0, type: 'dinner', leftover: false }] }) });
  assert.doesNotMatch(c.reply, /Tomato/);
});

// ---------- v5: feedback from testers ----------

test('severities and bucket levels never look like dates', async () => {
  const r = await think({ text: 'flushing 5', now, tz, texter: me(), entries: [], parser: stub({ symptoms: [{ label: 'Flushing', severity: 5, areas: [], minutesAgo: 0 }], meals: [] }) });
  assert.match(r.reply, /Logged flushing, 5 out of 10, at/);
  assert.doesNotMatch(r.reply, /\b\d{1,2}\/10\b/);
});

test('mild words score low even when the model guesses the middle', async () => {
  const r = await think({ text: 'face slightly red', now, tz, texter: me(), entries: [], parser: stub({ symptoms: [{ label: 'Flushing', severity: 5, areas: ['face'], minutesAgo: 0 }], meals: [] }) });
  assert.match(r.reply, /flushing, 3 out of 10/);
  assert.match(r.reply, /I went by “slightly”/);
  const put = r.effects.find((e) => e.type === 'put');
  assert.ok(put && put.type === 'put' && put.entry.value === 3);
  const n = await think({ text: 'slightly itchy 6', now, tz, texter: me(), entries: [], parser: stub({ symptoms: [{ label: 'Itching', severity: 6, areas: [], minutesAgo: 0 }], meals: [] }) });
  assert.match(n.reply, /itching, 6 out of 10/); // a number beats the words
});

test('two symptoms in one text get one reply', async () => {
  const r = await think({ text: 'itchy and flushed', now, tz, texter: me(), entries: [], parser: stub({ symptoms: [{ label: 'Itching', severity: 4, areas: [], minutesAgo: 0 }, { label: 'Flushing', severity: 6, areas: [], minutesAgo: 0 }], meals: [] }) });
  assert.match(r.reply, /Logged itching \(4 out of 10\) and flushing \(6 out of 10\) at/);
  assert.equal((r.reply.match(/🪣 Bucket/g) ?? []).length, 1);
  assert.equal(r.effects.filter((e) => e.type === 'put').length, 2);
});

test('the bucket is explained to new people and on request', async () => {
  const r = await think({ text: 'pizza for lunch', now, tz, texter: me(), entries: [], parser: stub({ meals: [{ name: 'pizza', ingredients: ['tomato', 'bread'], minutesAgo: 0, type: 'lunch', leftover: false }] }) });
  assert.match(r.reply, /The bucket adds up/);
  assert.match(r.reply, /how bad from 1 to 10/);
  const q = await think({ text: 'what is the bucket?', now, tz, texter: me(), entries: [] });
  assert.equal(q.intent, 'bucket_what');
  const demo = demoDiary(now, tz);
  const old = await think({ text: 'rice for lunch', now, tz, texter: me(), entries: demo.entries, parser: stub({ meals: [{ name: 'rice', ingredients: ['rice'], minutesAgo: 0, type: 'lunch', leftover: false }] }) });
  assert.doesNotMatch(old.reply, /The bucket adds up/);
});

// ---------- WhatsApp ----------
import { normaliseSender } from '../lib/conversation.js';
import { chunks, readWhatsAppEvent } from '../lib/whatsapp.js';

test('a WhatsApp message.received event is read, and others are ignored', () => {
  const evt = { id: 'evt_1', type: 'message.received', timestamp: '2026-12-13T10:00:00Z', data: { chat_id: 'cht_9', seq_from: 3, customer: '447700900123', customer_kind: 'phone_number', message: { id: 'msg_1', direction: 'inbound', parts: [{ type: 'text', body: 'itchy 6' }] } } };
  assert.deepEqual(readWhatsAppEvent(evt), { eventId: 'evt_1', chatId: 'cht_9', sender: '447700900123', text: 'itchy 6' });
  assert.equal(readWhatsAppEvent({ ...evt, type: 'message.sent' }), null);
  assert.equal(readWhatsAppEvent({ ...evt, data: { ...evt.data, message: { ...evt.data.message, direction: 'outbound' } } }), null);
});

test('the same phone number is one person on WhatsApp and iMessage', () => {
  assert.equal(normaliseSender('447700900123'), '+447700900123');
  assert.equal(normaliseSender('+447700900123'), '+447700900123');
  assert.equal(normaliseSender('me@icloud.com'), 'me@icloud.com');
});

test('long replies are split for WhatsApp without cutting a paragraph', () => {
  const long = Array.from({ length: 30 }, (_, i) => `Paragraph ${i} `.repeat(20)).join('\n\n');
  const c = chunks(long, 1000);
  assert.ok(c.length > 1 && c.every((x) => x.length <= 1000));
  assert.equal(c.join('\n\n'), long);
});
