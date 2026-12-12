/**
 * "Maya": one believable person with six months of HistaLog logs, written in the app's own sync format,
 * so the app, the Insights tab and the texting service's food timeline all read the same diary.
 *
 * Hidden truth (what the analysis should find):
 *   aged cheese  steady trigger, all six months (parmesan, cheddar, halloumi, feta, blue cheese)
 *   avocado      new trigger, only from NEW_FROM (guacamole counts)
 *   tomato       fading trigger, stops after FADE_BY (she started a DAO supplement)
 *   wine         threshold trigger: only on days the histamine bucket is already full
 *   spinach, yoghurt, coffee, chocolate: eaten often, never a problem for her
 * Plus life: short nights, stressful term-time weeks and hot days add flares no food explains.
 */
import { canonical } from '../lib/engine/foods.js';

export const PERSONA = { name: 'Maya', today: '2026-12-12', days: 181 };
export const NEW_FROM = '2026-11-19';
export const FADE_BY = '2026-09-08';
export const DAO_FROM = '2026-09-01';

export interface Row { kind: 'tile' | 'entry' | 'setting'; uid: string; updated_at: string; deleted: boolean; data: any }
export interface Truth { steady: string; fresh: string; freshFrom: string; fading: string; fadedBy: string; threshold: string; innocent: string[]; caused: Record<string, number>; background: number }

type Dish = { name: string; ings: string[]; meal: 'Breakfast' | 'Lunch' | 'Dinner' | 'Snack' | 'Drink'; out?: boolean; leftover?: boolean };
const d = (meal: Dish['meal'], name: string, ings: string[], extra: Partial<Dish> = {}): Dish => ({ meal, name, ings, ...extra });

const BREAKFAST = [
  d('Breakfast', 'Porridge with blueberries', ['oats', 'oat milk', 'blueberries']),
  d('Breakfast', 'Porridge with banana and honey', ['oats', 'oat milk', 'banana', 'honey']),
  d('Breakfast', 'Scrambled eggs on sourdough', ['eggs', 'sourdough', 'butter']),
  d('Breakfast', 'Toast and jam', ['bread', 'butter', 'apricot jam']),
  d('Breakfast', 'Greek yoghurt and granola', ['yoghurt', 'granola', 'honey']),
  d('Breakfast', 'Avocado on toast', ['sourdough', 'avocado', 'lemon', 'chilli flakes']),
];
const WEEKEND_BREAKFAST = [
  d('Breakfast', 'Smashed avocado and poached eggs', ['sourdough', 'avocado', 'eggs']),
  d('Breakfast', 'Pancakes with berries', ['flour', 'eggs', 'milk', 'blueberries', 'maple syrup']),
  d('Breakfast', 'Full English', ['eggs', 'bacon', 'sausage', 'baked beans', 'grilled tomato', 'toast']),
  d('Breakfast', 'Spinach omelette', ['eggs', 'spinach', 'butter']),
];
const LUNCH = [
  d('Lunch', 'Chicken salad wrap', ['tortilla', 'chicken', 'lettuce', 'cucumber', 'mayonnaise']),
  d('Lunch', 'Cheese and pickle sandwich', ['bread', 'cheddar', 'pickle', 'butter']),
  d('Lunch', 'Spinach and chicken salad', ['baby spinach', 'chicken', 'cucumber', 'olive oil']),
  d('Lunch', 'Tomato and basil soup', ['tomato', 'basil', 'onion', 'bread']),
  d('Lunch', 'Jacket potato with tuna mayo', ['potato', 'tuna', 'mayonnaise', 'sweetcorn']),
  d('Lunch', 'Jacket potato with cheese and beans', ['potato', 'cheddar', 'baked beans']),
  d('Lunch', 'Lentil soup', ['lentils', 'carrot', 'onion', 'celery']),
  d('Lunch', 'Halloumi wrap', ['halloumi', 'tortilla', 'peppers', 'hummus']),
  d('Lunch', 'Chicken, rice and broccoli', ['chicken', 'rice', 'broccoli']),
  d('Lunch', 'Salmon sushi', ['rice', 'salmon', 'seaweed', 'cucumber']),
];
const DINNER = [
  d('Dinner', 'Spaghetti bolognese', ['spaghetti', 'beef mince', 'tomato passata', 'onion', 'garlic', 'parmesan']),
  d('Dinner', 'Chicken stir fry', ['chicken', 'rice noodles', 'peppers', 'ginger', 'spring onion']),
  d('Dinner', 'Salmon, new potatoes and green beans', ['salmon', 'new potatoes', 'green beans', 'butter']),
  d('Dinner', 'Mushroom risotto', ['risotto rice', 'mushrooms', 'onion', 'parmesan']),
  d('Dinner', 'Chicken traybake', ['chicken thighs', 'sweet potato', 'courgette', 'red onion']),
  d('Dinner', 'Dal with rice and spinach', ['red lentils', 'onion', 'garlic', 'turmeric', 'rice', 'spinach']),
  d('Dinner', 'Homemade pizza', ['pizza dough', 'tomato sauce', 'mozzarella', 'basil']),
  d('Dinner', 'Beef tacos', ['beef mince', 'tortillas', 'guacamole', 'lettuce', 'cheddar']),
  d('Dinner', 'Chicken curry', ['chicken', 'onion', 'tomato', 'garlic', 'ginger', 'garam masala', 'rice']),
  d('Dinner', 'Prawn and avocado salad', ['prawns', 'avocado', 'lettuce', 'lime']),
  d('Dinner', 'Steak and salad', ['steak', 'rocket', 'cucumber', 'olive oil']),
  d('Dinner', 'Greek salad with pitta', ['tomato', 'cucumber', 'feta', 'red onion', 'pitta']),
];
const FRIDAY = [
  d('Dinner', 'Takeaway chicken tikka masala and naan', ['chicken', 'yoghurt', 'tomato', 'cream', 'naan'], { out: true }),
  d('Dinner', 'Takeaway margherita pizza', ['pizza base', 'tomato sauce', 'mozzarella'], { out: true }),
  d('Dinner', 'Fish and chips', ['cod', 'batter', 'chips', 'peas'], { out: true }),
  d('Dinner', 'Thai green curry', ['chicken', 'coconut milk', 'green beans', 'rice'], { out: true }),
  d('Dinner', 'Burger and fries', ['beef burger', 'brioche bun', 'cheddar', 'lettuce', 'fries'], { out: true }),
];
const SUNDAY = [
  d('Dinner', 'Roast chicken dinner', ['chicken', 'roast potatoes', 'carrots', 'peas', 'gravy']),
  d('Dinner', 'Fish pie', ['cod', 'potato', 'milk', 'cheddar', 'peas']),
];
const SNACKS = [
  d('Snack', 'Apple', ['apple']), d('Snack', 'Banana', ['banana']), d('Snack', 'Crisps', ['crisps']),
  d('Snack', 'Dark chocolate', ['dark chocolate']), d('Snack', 'Hummus and carrots', ['hummus', 'carrots']),
  d('Snack', 'Rice cakes', ['rice cakes']), d('Snack', 'Cheese and crackers', ['cheddar', 'crackers']),
  d('Snack', 'Yoghurt', ['yoghurt']), d('Snack', 'Strawberries', ['strawberries']),
];

const POINTS: Record<string, number> = { tomato: 3, aged_cheese: 3, wine: 3, avocado: 3, tinned_fish: 3, cured_meat: 3, yogurt: 2, spinach: 2, chocolate: 2, shellfish: 2, strawberry: 2, banana: 1, coffee: 1, mushroom: 1, pulses: 1, beer: 3, spirits: 2 };
const foodsOf = (dish: Dish) => Array.from(new Set(dish.ings.flatMap((i) => canonical(i))));

function rng(seed: number) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

/** London time → ISO (BST until 25 Oct 2026). */
const londonIso = (date: string, minute: number) => {
  const off = date < '2026-10-25' ? 60 : 0;
  const [y, m, dd] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, dd, 0, Math.round(minute) - off)).toISOString();
};
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

const TILES = [
  { uid: 'maya-sleep', kind: 'sleep', label: 'Sleep', color: '#1E1B4B', size: 'full', config: {} },
  { uid: 'maya-water', kind: 'counter', label: 'Water', color: '#3FA9F5', size: 'half', config: { step: 0.25, unit: 'L' } },
  { uid: 'maya-hives', kind: 'symptom', label: 'Hives & itching', color: '#F2546B', size: 'half', config: {} },
  { uid: 'maya-flush', kind: 'symptom', label: 'Flushing', color: '#F2546B', size: 'half', config: {} },
  { uid: 'maya-stress', kind: 'scale', label: 'Stress', color: '#FFAE3D', size: 'full', config: { lowLabel: 'Calm', highLabel: 'Very stressed' } },
  { uid: 'maya-feel', kind: 'scale', label: 'How I feel', color: '#7B6CF6', size: 'full', config: { lowLabel: 'Awful', highLabel: 'Great' } },
  { uid: 'maya-antihist', kind: 'med', label: 'Cetirizine', color: '#22C1A8', size: 'full', config: { dose: '10 mg', slots: ['Morning', 'Night'] } },
  { uid: 'maya-dao', kind: 'med', label: 'DAO enzyme', color: '#22C1A8', size: 'half', config: { dose: '1 capsule before dinner', slots: ['Before dinner'] } },
  { uid: 'maya-porridge', kind: 'meal', label: 'Porridge & blueberries', color: '#FF8A7A', size: 'half', config: { ingredients: ['oats', 'oat milk', 'blueberries'] } },
  { uid: 'maya-hot', kind: 'toggle', label: 'Hot day', color: '#6B7A99', size: 'half', config: { bucketPoints: 2 } },
  { uid: 'maya-exercise', kind: 'toggle', label: 'Exercise', color: '#6B7A99', size: 'half', config: { bucketPoints: 1 } },
  { uid: 'maya-period', kind: 'toggle', label: 'Period', color: '#6B7A99', size: 'half', config: { bucketPoints: 2 } },
];
const AREAS = ['Face', 'Neck', 'Chest', 'Arms', 'Hands', 'Back', 'Legs', 'Stomach'];

export function maya(seed = 42): { rows: Row[]; truth: Truth; entries: Row[] } {
  const r = rng(seed * 7919);
  const pick = <T>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const NOW = new Date().toISOString();
  const truth: Truth = { steady: 'aged_cheese', fresh: 'avocado', freshFrom: NEW_FROM, fading: 'tomato', fadedBy: FADE_BY, threshold: 'wine', innocent: ['spinach', 'yogurt', 'coffee', 'chocolate'], caused: {}, background: 0 };
  const start = addDays(PERSONA.today, -(PERSONA.days - 1));
  const out: Row[] = [];
  let n = 0;
  const put = (uid: string | null, tile: string | null, kind: string, date: string, minute: number, value: number | null, data: any) => {
    out.push({ kind: 'entry', uid: uid ?? `maya:${date}:${n++}`, updated_at: NOW, deleted: false, data: { tile_uid: tile, kind, date, ts: londonIso(date, minute), value, data } });
  };
  const sensitivity = (food: string, date: string, bucket: number) => {
    if (food === truth.steady) return 0.45;
    if (food === truth.fresh) return date >= NEW_FROM ? 0.62 : 0.02;
    if (food === truth.fading) return date < FADE_BY ? 0.55 : 0.03;
    if (food === truth.threshold) return bucket >= 8 ? 0.6 : 0.03;
    return 0;
  };
  let cycleDay = Math.floor(r() * 28);

  for (let k = 0; k < PERSONA.days; k++) {
    const date = addDays(start, k);
    const dow = new Date(`${date}T12:00:00Z`).getUTCDay(); // 0 Sun
    const weekend = dow === 0 || dow === 6;
    const term = date >= '2026-09-02' && !(date >= '2026-10-24' && date <= '2026-11-01');
    const holiday = date >= '2026-08-08' && date <= '2026-08-15';
    const summer = date < '2026-09-15';
    cycleDay = (cycleDay + 1) % 28;
    // Logging habit: keen at first, a little patchier in the busy autumn, sparse on holiday.
    const skipDay = holiday ? r() < 0.6 : r() < (term ? 0.08 : 0.04);
    const keen = holiday ? 0.45 : term ? 0.82 : 0.92;

    // Sleep and stress set the day's background.
    const bed = (weekend ? 23.5 : 22.75) * 60 + (r() - 0.4) * 90;
    let wake = (weekend ? 8.5 : 6.75) * 60 + (r() - 0.5) * 50;
    const badNight = r() < (term ? 0.14 : 0.08);
    if (badNight) wake -= 90 + r() * 60;
    const hours = Math.round(((wake + 1440 - bed) % 1440) / 6) / 10;
    const stress = Math.max(1, Math.min(10, Math.round((term && !weekend ? 5.5 : 3) + (r() - 0.5) * 4 + (badNight ? 1 : 0))));
    const hot = summer && date >= '2026-06-25' && date <= '2026-08-31' && r() < 0.28;
    const period = cycleDay < 5;

    if (!skipDay) {
      if (r() < 0.85) put(`day:maya-sleep:${date}`, 'maya-sleep', 'sleep', date, wake, hours, { label: 'Sleep', bed: Math.round((bed + 1440) % 1440), wake: Math.round(wake), quality: hours < 6 ? 'Poor' : hours > 7.5 ? 'Good' : 'OK' });
      if (r() < 0.6) put(`day:maya-water:${date}`, 'maya-water', 'counter', date, 21 * 60, Math.round((1.25 + r() * 1.25 + (hot ? 0.5 : 0)) * 4) / 4, { label: 'Water', unit: 'L' });
      if (r() < (term ? 0.6 : 0.4)) put(null, 'maya-stress', 'scale', date, 20.5 * 60, stress, { label: 'Stress', checkin: 'Evening', note: stress >= 8 ? pick(['Parents’ evening', 'Marking all weekend', 'Ofsted rumours', 'Long day']) : undefined });
      if (hot) put(`day:maya-hot:${date}`, 'maya-hot', 'toggle', date, 15 * 60, 1, { label: 'Hot day', bucketPoints: 2 });
      if (period && r() < 0.7) put(`day:maya-period:${date}`, 'maya-period', 'toggle', date, 9 * 60, 1, { label: 'Period', bucketPoints: 2 });
      if (r() < (weekend ? 0.5 : 0.3)) put(`day:maya-exercise:${date}`, 'maya-exercise', 'toggle', date, (weekend ? 10 : 18) * 60, 1, { label: 'Exercise', bucketPoints: 1 });
      if (date >= DAO_FROM && r() < 0.75) put(`slot:maya-dao:${date}:Before dinner`, 'maya-dao', 'med', date, 18.75 * 60, 1, { label: 'DAO enzyme', slot: 'Before dinner' });
    }

    // The day's food.
    const plan: [number, Dish][] = [];
    plan.push([(weekend ? 9.5 : 7.4) * 60 + r() * 50, weekend && r() < 0.6 ? pick(WEEKEND_BREAKFAST) : pick(BREAKFAST)]);
    if (r() < 0.88) plan.push([(weekend ? 13.5 : 12.6) * 60 + r() * 60, r() < 0.12 ? { ...pick(DINNER), meal: 'Lunch', leftover: true } : pick(LUNCH)]);
    const dinner = dow === 5 && r() < 0.7 ? pick(FRIDAY) : dow === 0 && r() < 0.6 ? pick(SUNDAY) : pick(DINNER);
    plan.push([19 * 60 + (r() - 0.3) * 80, dinner]);
    if (r() < 0.55) plan.push([(15.5 + r() * 2) * 60, pick(SNACKS)]);
    if (r() < 0.2) plan.push([(21 + r()) * 60, pick(SNACKS)]);
    if (r() < 0.88) plan.push([(weekend ? 10 : 7.9) * 60 + r() * 30, d('Drink', pick(['Oat latte', 'Coffee', 'Flat white']), ['coffee', 'oat milk'])]);
    if (r() < 0.25) plan.push([(14.5 + r()) * 60, d('Drink', 'Coffee', ['coffee'])]);
    const wineP = (dow === 5 || dow === 6 ? 0.55 : 0.1) + (holiday ? 0.3 : 0);
    if (r() < wineP) plan.push([(19.5 + r() * 1.5) * 60, d('Drink', pick(['Glass of red wine', 'Glass of red wine', 'Prosecco', 'Glass of rosé']), [pick(['red wine', 'red wine', 'prosecco', 'rosé wine'])])]);
    else if (r() < 0.06) plan.push([20 * 60, d('Drink', 'Gin and tonic', ['gin', 'tonic'])]);
    plan.sort((a, b) => a[0] - b[0]);

    let bucket = (hours < 6 ? 3 : hours < 7 ? 1 : 0) + (stress >= 7 ? 2 : 0) + (hot ? 2 : 0) + (period ? 2 : 0);
    let flare: { at: number; sev: number; cause: string; tile: string } | null = null;
    for (const [minute, dish] of plan) {
      const foods = foodsOf(dish);
      bucket += foods.reduce((a, f) => a + (POINTS[f] ?? 0), 0);
      if (!skipDay && r() < keen) {
        const ings = [...dish.ings, ...(dish.leftover ? ['leftover'] : [])];
        put(null, dish.name.startsWith('Porridge with blue') ? 'maya-porridge' : null, 'meal', date, minute, null, {
          label: dish.name, name: dish.name, ingredients: ings, meal: dish.meal === 'Drink' ? 'Drink' : dish.meal,
          out: dish.out || undefined, freshness: dish.leftover ? 'Leftover' : undefined, leftoverAge: dish.leftover ? '1 day' : undefined,
        });
      }
      for (const f of foods) {
        if (r() < sensitivity(f, date, bucket)) {
          const lag = 45 + r() * 180; // 45 min to ~4 h
          const at = minute + lag;
          if (!flare || at < flare.at) flare = { at, sev: 4 + Math.floor(r() * 4), cause: f, tile: r() < 0.6 ? 'maya-hives' : 'maya-flush' };
        }
      }
    }
    // Flares no food explains: short nights, stress, heat, hormones.
    const bg = 0.035 + (hours < 6 ? 0.07 : 0) + (stress >= 7 ? 0.05 : 0) + (hot ? 0.05 : 0) + (period ? 0.03 : 0);
    if (!flare && r() < bg) { flare = { at: (11 + r() * 10) * 60, sev: 4 + Math.floor(r() * 3), cause: '', tile: r() < 0.5 ? 'maya-hives' : 'maya-flush' }; }

    if (flare && !skipDay && flare.at < 24 * 60 - 10) {
      if (flare.cause) truth.caused[flare.cause] = (truth.caused[flare.cause] ?? 0) + 1; else truth.background++;
      const hives = flare.tile === 'maya-hives';
      const areas = Array.from(new Set([pick(hives ? ['Neck', 'Arms', 'Chest', 'Back'] : ['Face', 'Neck', 'Chest']), ...(r() < 0.5 ? [pick(AREAS)] : [])]));
      const context = Array.from(new Set([...(flare.at > 18 * 60 ? ['Eating or within 1 hour after'] : []), ...(hot ? ['Room too hot'] : []), ...(r() < 0.3 ? [pick(['At home', 'At work', 'Walking', 'Shower'])] : [])]));
      const notes = hives
        ? ['Itchy welts, worse when I scratched', 'Hives came up quite fast', 'Prickly and itchy, a few raised bumps', 'Itching all evening', 'Rash on my neck again']
        : ['Face went hot and red', 'Flushed and a bit of a headache', 'Hot cheeks and chest, pounding heart for a bit', 'Red blotches on my chest', 'Felt flushed and blocked nose'];
      const minute = Math.min(23 * 60 + 40, flare.at + (r() < 0.3 ? 30 + r() * 90 : 0)); // sometimes logged a bit later
      put(null, flare.tile, 'symptom', date, minute, flare.sev, { label: hives ? 'Hives & itching' : 'Flushing', severity: flare.sev, areas, context, note: r() < 0.55 ? pick(notes) : undefined });
      if (flare.sev >= 5 && r() < 0.8) {
        const slot = minute + 20 < 15 * 60 ? 'Morning' : 'Night';
        put(`slot:maya-antihist:${date}:${slot}`, 'maya-antihist', 'med', date, Math.min(23 * 60 + 30, minute + 20), 1, { label: 'Cetirizine', slot });
      }
    } else if (!skipDay && r() < 0.06) {
      put(null, 'maya-hives', 'symptom', date, (12 + r() * 9) * 60, 2 + Math.floor(r() * 2), { label: 'Hives & itching', severity: 2 + Math.floor(r() * 2), areas: [pick(AREAS)], context: [], note: pick(['Bit itchy', 'Slightly prickly, nothing much', undefined]) });
    }
    if (!skipDay && r() < 0.45) put(null, 'maya-feel', 'scale', date, 21.5 * 60, Math.max(1, Math.min(10, Math.round(7 - (flare ? 2.5 : 0) - (hours < 6 ? 1.5 : 0) + (r() - 0.5) * 2))), { label: 'How I feel', checkin: 'Evening' });
  }

  const tiles: Row[] = TILES.map((t, i) => ({ kind: 'tile', uid: t.uid, updated_at: NOW, deleted: false, data: { kind: t.kind, label: t.label, color: t.color, size: t.size, position: i, config: t.config } }));
  const settings: Row[] = [
    { kind: 'setting', uid: 'areas', updated_at: NOW, deleted: false, data: { value: AREAS } },
    { kind: 'setting', uid: 'context', updated_at: NOW, deleted: false, data: { value: ['Just woke up', 'Eating or within 1 hour after', 'Exercise or walking fast', 'Room too hot', 'Shower', 'Stressful moment', 'At home', 'At work', 'Walking'] } },
  ];
  return { rows: [...tiles, ...settings, ...out], truth, entries: out };
}
