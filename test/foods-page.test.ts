// Tests for public/foods.html ("Can I eat it?"). Written by Shelled; adapted to run under tsx with the real food list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../public/foods.html', import.meta.url), 'utf8');
const script = html.match(/<script>\s*([\s\S]*?)\s*<\/script>/)![1];
const context: any = {
  URLSearchParams,
  location: { hash: '#q=appls&cat=produce&level=low', pathname: '/foods.html' },
  history: { replaceState: (_s: unknown, _t: string, url: string) => { context.location.hash = url.includes('#') ? url.slice(url.indexOf('#')) : ''; } },
  window: {},
};
vm.runInNewContext(script, context);
const { filteredFoods, parseHash, formatHash } = context.window.HistaLogFoods;

const foods = [
  { name: 'Apples', cat: 'produce', level: 'low' },
  { name: 'Chicken, fresh', cat: 'protein', level: 'low' },
  { name: 'Spinach', cat: 'produce', level: 'high' },
];

test('search prioritizes prefixes and tolerates a small typo', () => {
  assert.equal(filteredFoods(foods, 'chic', 'all', 'all')[0].name, 'Chicken, fresh');
  assert.equal(filteredFoods(foods, 'appls', 'all', 'all')[0].name, 'Apples');
});

test('search applies category and level filters', () => {
  assert.deepEqual(filteredFoods(foods, '', 'produce', 'low').map((f: { name: string }) => f.name), ['Apples']);
});

test('hash state round-trips query and filters', () => {
  const parsed = parseHash('#q=appls&cat=produce&level=low');
  assert.deepEqual({ ...parsed }, { query: 'appls', category: 'produce', level: 'low' });
  assert.equal(formatHash(parsed), '#q=appls&cat=produce&level=low');
  assert.equal(formatHash({ query: '', category: 'all', level: 'all' }), '');
});

test('works on the real food list the app uses', () => {
  const data = JSON.parse(readFileSync(new URL('../public/foods.json', import.meta.url), 'utf8'));
  assert.ok(data.foods.length > 200);
  assert.equal(filteredFoods(data.foods, 'chedar', 'all', 'all')[0].name, 'Cheddar');
  assert.equal(filteredFoods(data.foods, 'avocado', 'all', 'all')[0].level, 'high');
  assert.ok(filteredFoods(data.foods, '', 'dairy', 'low').every((f: { cat: string; level: string }) => f.cat === 'dairy' && f.level === 'low'));
});

test('real list: other names, singulars and Indian names find the right food', () => {
  const data = JSON.parse(readFileSync(new URL('../public/foods.json', import.meta.url), 'utf8'));
  const top = (q: string) => filteredFoods(data.foods, q, 'all', 'all')[0]?.name;
  const cases: [string, string][] = [
    ['lemon', 'Lemon'], ['lemon juice', 'Lemon'], ['nimbu', 'Lemon'], ['haldi', 'Turmeric'], ['jeera', 'Cumin'], ['roti', 'Roti'],
    ['idli', 'Idli'], ['poha', 'Poha (flattened rice)'], ['bhindi', 'Okra'], ['capsicum', 'Bell pepper'], ['zucchini', 'Courgette'],
    ['blueberry', 'Blueberries'], ['jaggery', 'Jaggery'], ['coconut water', 'Coconut water'], ['dahi', 'Yogurt'], ['methi', 'Fenugreek leaves'],
  ];
  for (const [q, want] of cases) assert.equal(top(q), want, q);
  assert.equal(top('tamarind'), 'Tamarind');
  assert.ok(!filteredFoods(data.foods, 'tamarind', 'all', 'all').some((f: { name: string }) => f.name === 'Tamari'));
  assert.equal(data.foods.find((f: { name: string }) => f.name === 'Lemon').level, 'trigger');
  assert.equal(filteredFoods(data.foods, 'dragon fruit', 'all', 'all').length, 0);
});
