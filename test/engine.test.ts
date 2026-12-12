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

test('"my chart" gives a private link that opens only that diary, and the page renders', async () => {
  const { think } = await import('../lib/brain.js');
  const { readReportToken } = await import('../lib/token.js');
  const { renderReport } = await import('../lib/report.js');
  const now = new Date('2026-12-12T18:00:00Z');
  const r = await think({ text: 'my chart', now, tz: 'Europe/London', texter: { senderHash: 'x', chatId: 'c', diaryId: 'diary-42', linked: false, consentAt: '2026-06-01T00:00:00Z', stoppedAt: null, triggers: [] }, entries: [] as any });
  const tok = r.reply.match(/t=([\w.-]+)/)![1];
  assert.equal(readReportToken(tok, now.getTime()), 'diary-42');
  assert.equal(readReportToken(tok, now.getTime() + 8 * 864e5), null, 'expires after 7 days');
  assert.equal(readReportToken(tok.slice(0, -2) + 'xx', now.getTime()), null, 'tampered token rejected');
  const { entries } = simulate(8, '2026-12-12');
  const html = renderReport(analyze(entries, { today: '2026-12-12', priors: tablePriors() }), { demo: true, days: 180 });
  assert.match(html, /<svg/);
  assert.match(html, /New trigger/);
  assert.match(html, /Settling down/);
});

test('REMIND ON / at 9pm / OFF set the check-in hour', async () => {
  const { think } = await import('../lib/brain.js');
  const texter = { senderHash: 'x', chatId: 'c', diaryId: 'd', linked: false, consentAt: '2026-06-01T00:00:00Z', stoppedAt: null, triggers: [] };
  const hour = async (text: string) => ((await think({ text, now: new Date('2026-12-12T18:00:00Z'), tz: 'Europe/London', texter, entries: [] as any })).effects.find((e: any) => e.type === 'texter') as any)?.patch.remindHour;
  assert.equal(await hour('REMIND ON'), 20);
  assert.equal(await hour('remind me at 9pm'), 21);
  assert.equal(await hour('remind me at 8'), 20);
  assert.equal(await hour('Remind me at 7am'), 7);
  assert.equal(await hour('remind off'), null);
});

test('check-in: due once at the local hour; nudge, summary and quiet rules', async () => {
  const { due, checkinMessage } = await import('../lib/checkin.js');
  const fri20 = new Date('2026-12-11T20:10:00Z'); // 20:10 London, a Friday
  assert.ok(due(20, null, fri20, 'Europe/London'));
  assert.ok(!due(20, '2026-12-11', fri20, 'Europe/London'), 'only once a day');
  assert.ok(!due(20, null, fri20, 'Europe/Berlin'), '21:10 in Berlin');
  assert.ok(!due(null, null, fri20, 'Europe/London'));
  assert.match(checkinMessage([], fri20, 'Europe/London')!, /what did you eat today/);
  const meal = { uid: 'm', kind: 'meal', date: '2026-12-11', ts: '2026-12-11T12:30:00Z', value: null, data: { name: 'Pasta', ingredients: ['tomato', 'parmesan'], via: 'text' } };
  assert.match(checkinMessage([meal], fri20, 'Europe/London')!, /Today so far: 1 meal[\s\S]*Bucket today/);
  assert.equal(checkinMessage([{ ...meal, ts: '2026-12-11T19:30:00Z' }], fri20, 'Europe/London'), null, 'logged 40 min ago: stay quiet');
  const sun = new Date('2026-12-13T20:05:00Z');
  const { entries } = simulate(8, '2026-12-13');
  const week = checkinMessage(entries as any, sun, 'Europe/London')!;
  assert.match(week, /Your week: \d+ meals over \d+ days, \d+ flares/);
  assert.match(week, /my chart/);
  console.log(week);
});

test('menu helper ranks gentlest first and puts personal triggers last', async () => {
  const { think } = await import('../lib/brain.js');
  const { fallback, menuList } = await import('../lib/parse.js');
  assert.deepEqual(menuList('MENU\nTuna niçoise £12\nRoast chicken, mash and greens £15\nCheeseburger'), ['tuna niçoise', 'roast chicken, mash and greens', 'cheeseburger']);
  assert.deepEqual(menuList('which should I order: pad thai or chicken curry?'), ['pad thai', 'chicken curry']);
  assert.equal(menuList('had pasta with tomato for lunch'), null);
  const texter = { senderHash: 'x', chatId: 'c', diaryId: 'd', linked: false, consentAt: '2026-06-01T00:00:00Z', stoppedAt: null, triggers: ['tomato'] };
  const r = await think({ text: 'menu: margherita pizza, roast chicken with rice, spaghetti carbonara', now: new Date('2026-12-12T19:00:00Z'), tz: 'Europe/London', texter, entries: [] as any, parser: async (t: string) => ({ parsed: fallback(t), telemetry: null }) });
  assert.equal(r.intent, 'menu');
  const rows = r.reply.split('\n').filter((l) => /^\d\./.test(l));
  assert.match(rows[0], /Roast chicken/);
  assert.match(rows[rows.length - 1], /⛔ Margherita pizza.*trigger/);
  assert.deepEqual(r.effects, [], 'a menu question logs nothing');
});
