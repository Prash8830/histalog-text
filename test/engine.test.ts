import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonical, mealFoods } from '../lib/engine/foods.js';
import { analyze, timing } from '../lib/engine/analyze.js';
import { tablePriors } from '../lib/engine/priors.js';
import { verify } from '../research/pipeline.js';
import { simulate } from '../sim/simulate.js';

test('food words map to one id', () => {
  assert.deepEqual(canonical('cherry tomatoes'), ['tomato']);
  assert.deepEqual(canonical('cream cheese'), ['fresh_cheese']);
  assert.deepEqual(canonical('ginger tea'), ['herbal_tea']);
  assert.deepEqual(mealFoods('Spaghetti bolognese', []), ['tomato', 'wheat']);
});

test('timing curve peaks 15 min to 6 h after a meal', () => {
  assert.equal(timing(2), 1);
  assert.equal(timing(-1), 0);
  assert.ok(timing(18) < timing(8) && timing(8) < timing(3));
});

test('research quotes must really be in the source', () => {
  const src = 'Mature cheese may contain up to 2000 mg/kg histamine, while fresh cheese contains little.';
  const ok = { doc: 'x', food_text: 'mature cheese', food: ['aged_cheese'], type: 'histamine_content' as const, min_mg_kg: null, max_mg_kg: 2000, note: '', quote: 'Mature cheese may contain up to 2000 mg/kg histamine' };
  assert.equal(verify(ok, src), null);
  assert.equal(verify({ ...ok, quote: 'Mature cheese contains 5000 mg/kg histamine' }, src), 'quote not in source');
  assert.match(verify({ ...ok, max_mg_kg: 5000 }, src)!, /number 5000/);
});

test('simulated person: finds the planted pattern without flagging harmless food', () => {
  const { entries, truth } = simulate(3);
  const a = analyze(entries, { today: '2026-12-12', priors: tablePriors() });
  const st = (id: string) => a.foods.find((f) => f.members.includes(id))?.status;
  assert.ok(['active', 'new'].includes(st(truth.steady)!), `steady ${truth.steady} was ${st(truth.steady)}`);
  for (const id of ['rice', 'potato', 'lettuce']) assert.ok(!['active', 'new', 'threshold'].includes(st(id) ?? 'unsure'), `${id} flagged`);
  assert.ok(a.headline.length > 0);
});

test('two good days is not proof', () => {
  const entries = [0, 1].flatMap((d) => [
    { kind: 'meal', date: `2026-12-0${d + 1}`, ts: `2026-12-0${d + 1}T12:00:00Z`, value: null, data: { name: 'Pizza', ingredients: ['tomato'] } },
    { kind: 'symptom', date: `2026-12-0${d + 1}`, ts: `2026-12-0${d + 1}T14:00:00Z`, value: 6, data: {} },
  ]);
  const t = analyze(entries, { today: '2026-12-12', priors: tablePriors() }).foods.find((f) => f.food === 'tomato')!;
  assert.notEqual(t.status, 'safe');
  assert.ok(t.recent.low < 0.5, 'interval stays wide with 2 meals');
});

test('texting "my triggers" with six months of diary uses the full analysis', async () => {
  const { think } = await import('../lib/brain.js');
  const { entries, truth } = simulate(3);
  const now = new Date('2026-12-12T18:00:00Z');
  const r = await think({ text: 'my triggers', now, tz: 'Europe/London', texter: { senderHash: 'x', chatId: 'c', diaryId: 'd', linked: false, consentAt: '2026-06-01T00:00:00Z', stoppedAt: null, triggers: [] }, entries: entries.map((e, i) => ({ uid: String(i), ...e })) as any, parser: async () => ({ parsed: { meals: [], symptoms: [], ask: [], today: false, triggers: true, avoid: [], chat: '' }, telemetry: null }) as any });
  assert.match(r.reply, /days logged/);
  assert.match(r.reply, new RegExp(truth.steady.replace('_', ' '), 'i'));
  console.log(r.reply);
});
