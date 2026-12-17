import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readReviewText, splitRating } from '../lib/review.js';
import { think } from '../lib/brain.js';

test('REVIEW texts: rating and words in any common shape', () => {
  assert.deepEqual(readReviewText('REVIEW 5 so easy to log'), { rating: 5, body: 'so easy to log' });
  assert.deepEqual(readReviewText('review: 4/5 good, wish it had recipes'), { rating: 4, body: 'good, wish it had recipes' });
  assert.deepEqual(readReviewText('Feedback ★★★ replies were slow'), { rating: 3, body: 'replies were slow' });
  assert.deepEqual(readReviewText('rate 2 stars - confusing'), { rating: 2, body: 'confusing' });
  assert.deepEqual(readReviewText('review love it'), { rating: null, body: 'love it' });
  assert.deepEqual(readReviewText('review'), { rating: null, body: '' });
  assert.equal(readReviewText('pizza for lunch'), null);
  assert.equal(readReviewText('reviewing my meals'), null);
  assert.deepEqual(splitRating('10 days in, love it'), { rating: null, body: '10 days in, love it' });
});

const ctx = (text: string) => ({ text, now: new Date('2026-12-17T12:00:00Z'), tz: 'Europe/London', texter: null, entries: [], parser: async () => { throw new Error('model should not be called'); } });

test('REVIEW works before START and never calls the model', async () => {
  const r = await think(ctx('REVIEW 5 so easy, ok to share') as any);
  assert.equal(r.intent, 'review');
  assert.deepEqual(r.effects, [{ type: 'review', rating: 5, body: 'so easy, ok to share', show: true }]);
  assert.match(r.reply, /Thank you for the 5\/5/);
  const ask = await think(ctx('review') as any);
  assert.equal(ask.intent, 'review_ask');
  assert.equal(ask.effects.length, 0);
});

test('DELETE MY ACCOUNT (and similar) erases, even before START', async () => {
  for (const msg of ['DELETE MY ACCOUNT.', 'delete', 'Delete my data', 'forget me', 'remove my account']) {
    const r = await think(ctx(msg) as any);
    assert.equal(r.intent, 'delete', msg);
    assert.ok(r.effects.some((e: any) => e.type === 'erase'), msg);
  }
  const keep = await think(ctx('deleted the last log by mistake') as any);
  assert.notEqual(keep.intent, 'delete');
});

test('texting: bare REVIEW waits, and the next plain reply is saved as the review', async () => {
  const now = new Date('2026-12-17T12:00:00Z');
  const texter: any = { senderHash: 'abc', chatId: null, diaryId: 'd', linked: false, consentAt: '2026-12-10T00:00:00Z', stoppedAt: null, triggers: [] };
  const ask = await think({ ...ctx('review'), texter } as any);
  assert.equal(ask.intent, 'review_ask');
  const wait = (ask.effects[0] as any).patch.reviewWaitUntil;
  assert.ok(wait > now.toISOString());
  const reply = await think({ ...ctx('4 love the replies, wish it had recipes'), texter: { ...texter, reviewWaitUntil: wait } } as any);
  assert.equal(reply.intent, 'review');
  assert.deepEqual(reply.effects[0], { type: 'review', rating: 4, body: 'love the replies, wish it had recipes', show: false });
  // A command inside the window is still a command.
  const stop = await think({ ...ctx('STOP'), texter: { ...texter, reviewWaitUntil: wait } } as any);
  assert.equal(stop.intent, 'stop');
});
