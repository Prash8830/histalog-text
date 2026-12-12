/**
 * Synthetic people with a known truth, to measure how well the analysis reads a diary.
 * Six months of European meals, logging gaps, random non-food flares, short-sleep days, and planted triggers:
 *   steady (always reacts), new (starts ~3 weeks before today), fading (stops in month 3–4),
 *   threshold (reacts only when the day's bucket is already full).
 */
import type { DiaryEntryLike } from '../lib/engine/analyze.js';

export interface Truth { caused: Record<string, number>; steady: string; fresh: string; freshFrom: string; fading: string; fadedBy: string; threshold: string; innocent: string[] }

type Dish = { name: string; ings: string[]; foods: string[] };
const D = (name: string, ings: string[], foods: string[]): Dish => ({ name, ings, foods });

// Ingredient words vary on purpose ("tomatoes", "cherry tomatoes"): the old method splits them, the new one doesn't.
const BREAKFAST: Dish[] = [
  D('Porridge with banana', ['oats', 'milk', 'banana'], ['oats', 'milk', 'banana']),
  D('Porridge with blueberries', ['oat', 'milk', 'blueberries'], ['oats', 'milk', 'blueberry']),
  D('Toast and eggs', ['bread', 'butter', 'eggs'], ['wheat', 'milk', 'egg']),
  D('Yogurt and granola', ['yoghurt', 'granola', 'strawberries'], ['yogurt', 'oats', 'strawberry']),
  D('Croissant', ['croissant', 'butter'], ['wheat', 'milk']),
];
const LUNCH: Dish[] = [
  D('Cheese sandwich', ['bread', 'cheddar', 'lettuce'], ['wheat', 'aged_cheese', 'lettuce']),
  D('Ham sandwich', ['bread', 'ham', 'butter'], ['wheat', 'cured_meat', 'milk']),
  D('Greek salad', ['lettuce', 'tomatoes', 'cucumber', 'feta', 'olives'], ['lettuce', 'tomato', 'cucumber', 'aged_cheese', 'olives']),
  D('Chicken rice bowl', ['rice', 'chicken', 'broccoli'], ['rice', 'fresh_meat', 'broccoli']),
  D('Tomato soup', ['tomato', 'onion', 'bread'], ['tomato', 'onion', 'wheat']),
  D('Tuna salad', ['tuna', 'lettuce', 'cucumber'], ['tinned_fish', 'lettuce', 'cucumber']),
  D('Avocado toast', ['bread', 'avocado', 'egg'], ['wheat', 'avocado', 'egg']),
  D('Lentil soup', ['lentils', 'onion', 'carrot'], ['pulses', 'onion', 'carrot']),
];
const DINNER: Dish[] = [
  D('Chicken, rice and courgette', ['chicken', 'rice', 'courgette'], ['fresh_meat', 'rice', 'courgette']),
  D('Salmon and potatoes', ['salmon', 'potatoes', 'broccoli'], ['fresh_fish', 'potato', 'broccoli']),
  D('Spaghetti bolognese', ['spaghetti', 'beef', 'tomato sauce', 'onion', 'parmesan'], ['wheat', 'fresh_meat', 'tomato', 'onion', 'aged_cheese']),
  D('Margherita pizza', ['pizza base', 'cherry tomatoes', 'mozzarella'], ['wheat', 'tomato', 'fresh_cheese']),
  D('Vegetable curry', ['rice', 'curry powder', 'onion', 'cauliflower'], ['rice', 'spices', 'onion', 'cauliflower']),
  D('Steak and chips', ['steak', 'chips', 'lettuce'], ['fresh_meat', 'potato', 'lettuce']),
  D('Stir fry', ['rice noodles', 'soy sauce', 'chicken', 'pepper'], ['wheat', 'soy_sauce', 'fresh_meat', 'pepper']),
  D('Avocado and prawn salad', ['avocado', 'prawns', 'lettuce'], ['avocado', 'shellfish', 'lettuce']),
  D('Mushroom risotto', ['risotto rice', 'mushrooms', 'parmesan'], ['rice', 'mushroom', 'aged_cheese']),
];
const EXTRAS: Dish[] = [
  D('Glass of red wine', ['wine'], ['wine']), D('Coffee', ['coffee'], ['coffee']), D('Chocolate', ['chocolate'], ['chocolate']),
  D('Beer', ['beer'], ['beer']), D('Apple', ['apple'], ['apple']), D('Banana', ['banana'], ['banana']),
];

function rng(seed: number) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const pick = <T>(r: () => number, xs: T[]) => xs[Math.floor(r() * xs.length)];
const iso = (d: Date) => d.toISOString().slice(0, 10);

const CANDIDATES = ['tomato', 'aged_cheese', 'wine', 'avocado', 'chocolate', 'shellfish', 'tinned_fish', 'strawberry', 'cured_meat', 'yogurt', 'soy_sauce', 'mushroom', 'coffee', 'banana', 'olives'];
const POINTS: Record<string, number> = { tomato: 3, aged_cheese: 3, wine: 3, avocado: 3, tinned_fish: 3, cured_meat: 3, yogurt: 3, soy_sauce: 3, olives: 3, spinach: 3, chocolate: 2, shellfish: 2, strawberry: 2, banana: 2, coffee: 1, mushroom: 1, pulses: 1, wheat: 1, onion: 1, beer: 3 };

export function simulate(seed: number, today = '2026-12-12', days = 180): { entries: DiaryEntryLike[]; truth: Truth; sensitivity: (food: string, date: string, bucket: number) => number } {
  const r = rng(seed * 7919);
  const roles = [...CANDIDATES].sort(() => r() - 0.5);
  const truth: Truth = {
    caused: {}, steady: roles[0], fresh: roles[1], fading: roles[2], threshold: roles[3],
    freshFrom: '', fadedBy: '', innocent: ['rice', 'potato', 'fresh_meat', 'lettuce', 'onion', 'wheat', 'oats', 'milk', 'broccoli', 'cucumber', 'courgette', 'egg', 'carrot', 'apple', 'blueberry'],
  };
  const end = new Date(`${today}T12:00:00Z`);
  const start = new Date(end.getTime() - (days - 1) * 864e5);
  truth.freshFrom = iso(new Date(end.getTime() - (14 + Math.floor(r() * 14)) * 864e5));
  truth.fadedBy = iso(new Date(start.getTime() + (75 + Math.floor(r() * 45)) * 864e5));
  const P_TRIGGER = 0.55 + r() * 0.2;
  const sensitivity = (food: string, date: string, bucket: number) => {
    if (food === truth.steady) return P_TRIGGER;
    if (food === truth.fresh) return date >= truth.freshFrom ? P_TRIGGER : 0;
    if (food === truth.fading) return date < truth.fadedBy ? P_TRIGGER : 0;
    if (food === truth.threshold) return bucket >= 8 ? P_TRIGGER : 0.02;
    return 0;
  };
  // Make sure the planted foods actually get eaten: favourite dishes contain them.
  const likes = (d: Dish) => d.foods.some((f) => [truth.steady, truth.fresh, truth.fading, truth.threshold].includes(f)) ? 1.6 : 1;
  const choose = (xs: Dish[]) => { const w = xs.map(likes); let x = r() * w.reduce((a, b) => a + b, 0); for (let i = 0; i < xs.length; i++) { x -= w[i]; if (x <= 0) return xs[i]; } return xs[xs.length - 1]; };

  const entries: DiaryEntryLike[] = [];
  let uid = 0;
  for (let k = 0; k < days; k++) {
    const day = new Date(start.getTime() + k * 864e5);
    const date = iso(day);
    const logs = r() < 0.85;                   // some days nothing gets logged
    const sleep = 5 + r() * 4;
    const stressed = r() < 0.15;
    if (logs) {
      entries.push({ uid: `s${uid++}`, kind: 'sleep', date, ts: `${date}T07:00:00.000Z`, value: Math.round(sleep * 10) / 10, data: {} });
      if (stressed) entries.push({ uid: `s${uid++}`, kind: 'scale', date, ts: `${date}T20:00:00.000Z`, value: 7, data: { label: 'Stress' } });
    }
    const plan: [number, Dish][] = [[8 + r(), choose(BREAKFAST)], [13 + r(), choose(LUNCH)], [19 + r(), choose(DINNER)]];
    if (r() < 0.5) plan.push([16 + r(), pick(r, EXTRAS)]);
    if (r() < 0.25) plan.push([21, pick(r, EXTRAS.slice(0, 1).concat(EXTRAS.slice(3, 4)))]);
    let bucket = 0;
    let flareAt: number | null = null;
    let sev = 0;
    let cause = '';
    for (const [hour, dish] of plan.sort((a, b) => a[0] - b[0])) {
      bucket += dish.foods.reduce((a, f) => a + (POINTS[f] ?? 0), 0);
      const t = new Date(day.getTime() - 12 * 36e5 + hour * 36e5);
      if (logs && r() < 0.9) entries.push({ uid: `m${uid++}`, kind: 'meal', date, ts: t.toISOString(), value: null, data: { name: dish.name, ingredients: dish.ings } });
      for (const f of dish.foods) {
        if (r() < sensitivity(f, date, bucket)) {
          const lag = Math.exp(Math.log(2) + 0.7 * (r() * 2 - 1)) ; // ~1–4 h
          const at = t.getTime() + lag * 36e5;
          if (flareAt == null || at < flareAt) { flareAt = at; sev = 4 + Math.floor(r() * 5); cause = f; }
        }
      }
    }
    // Background flares: 4% a day, 12% after short sleep or on a stressed day.
    if (r() < (sleep < 6.5 || stressed ? 0.12 : 0.04)) { const at = day.getTime() - 12 * 36e5 + (10 + r() * 12) * 36e5; if (flareAt == null) { flareAt = at; sev = 4 + Math.floor(r() * 3); cause = ''; } }
    if (logs && flareAt != null && cause) truth.caused[cause] = (truth.caused[cause] ?? 0) + 1;
    if (logs && flareAt != null) {
      const ft = new Date(flareAt);
      entries.push({ uid: `f${uid++}`, kind: 'symptom', date: iso(ft), ts: ft.toISOString(), value: sev, data: { label: 'Itching', severity: sev } });
    }
  }
  return { entries, truth, sensitivity };
}
