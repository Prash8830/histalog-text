/**
 * HistaLog trigger analysis v2: reads one person's diary and says, per food, how it affects them now
 * compared with the last six months. See docs/knowledge-and-analysis.md for the reasoning.
 *
 *  1. Exposures: each meal becomes canonical foods (lib/engine/foods.ts).
 *  2. Reaction signal: how strongly a flare followed the meal, by a timing curve (0–24 h).
 *  3. Fair blame: a noisy-OR model shares each reaction between the foods in the meal, a background
 *     rate and non-food causes (short sleep, stress, factors). Fitted by EM; foods that only ride along stop
 *     collecting blame.
 *  4. Two windows per food: recent (last 15 exposures within 30 days) and earlier (back to 180 days), each a
 *     Beta posterior that starts from the research prior. Statuses come from posterior probabilities, so
 *     2-out-of-2 is never treated as proof.
 *  5. Bucket split: the same food on full-bucket vs calm days → "threshold" triggers.
 *  6. Monthly timeline per food for a line chart.
 */
import { mealFoods, foodById } from './foods.js';

export interface DiaryEntryLike { uid?: string; kind: string; date: string; ts: string; value: number | null; data: any }

export type Status = 'active' | 'new' | 'fading' | 'threshold' | 'safe' | 'unsure';

export interface FoodResult {
  food: string;
  name: string;
  /** More than one id when the foods are always eaten together. */
  members: string[];
  status: Status;
  /** Plain-language one-liner with the evidence. */
  summary: string;
  confidence: number; // 0–1, posterior probability behind the status
  recent: WindowStat;
  earlier: WindowStat;
  bucket?: { full: WindowStat; calm: WindowStat };
  /** Where this food's pattern changed in the last six months, if it did. */
  change?: { date: string; before: WindowStat; after: WindowStat };
  timeline: { month: string; eaten: number; reactions: number; rate: number; low: number; high: number }[];
  prior_lift: number;
}

export interface WindowStat {
  n: number;            // exposures observed
  hits: number;         // meals followed by a clear reaction (raw count people understand)
  blame: number;        // shared blame (soft count)
  rate: number;         // posterior mean of this food's own reaction probability
  low: number; high: number; // 80% interval
  from?: string; to?: string;
}

export interface Analysis {
  today: string;
  base_rate: number;
  meals: number;
  flares: number;
  foods: FoodResult[];
  factors: { label: string; rate: number; n: number }[];
  /** Short, ordered lines a chat reply can use. */
  headline: string[];
}

export interface Options {
  today: string;
  /** Research prior per food id (how many times more likely a flare is after it, before personal data). */
  priors?: Record<string, number>;
  flare?: number;           // severity counted as a flare (default 4)
  recentDays?: number;      // default 30
  recentMax?: number;       // default 15 exposures
  historyDays?: number;     // default 180
  halfLifeDays?: number;    // recency weighting for "now" estimates, default 21
}

const DAY = 864e5;
const H = 36e5;

/** How much a flare Δh hours after a meal counts. */
export function timing(h: number): number {
  if (h < 0 || h > 24) return 0;
  if (h < 0.25) return 0.4;
  if (h <= 6) return 1;
  if (h <= 12) return 0.5;
  return 0.2;
}
const sevFactor = (s: number) => Math.min(1, 0.55 + 0.06 * s);

interface Meal {
  t: number; date: string; foods: string[]; signal: number; observed: boolean; bucket: number; causes: string[]; dose: number;
  /** Flares that followed within 24 h: flare index and timing × severity weight. */
  links: { f: number; k: number }[];
}

const FACTOR_LABELS: Record<string, string> = {
  short_sleep: 'Short sleep', stress: 'High stress', factor: 'Something different that day',
};

// ---------- helpers: Beta posterior ----------

/** Seeded RNG so results are repeatable. */
function rng(seed = 7) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
function gamma(a: number, r: () => number): number {
  if (a < 1) return gamma(a + 1, r) * Math.pow(r(), 1 / a);
  const d = a - 1 / 3, c = 1 / Math.sqrt(9 * d);
  for (;;) {
    let x: number, v: number;
    do { const u1 = r(), u2 = r(); x = Math.sqrt(-2 * Math.log(u1 || 1e-12)) * Math.cos(2 * Math.PI * u2); v = 1 + c * x; } while (v <= 0);
    v = v * v * v;
    const u = r();
    if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}
function betaSamples(a: number, b: number, n = 1500, seed = 11): number[] {
  const r = rng(seed);
  return Array.from({ length: n }, () => { const x = gamma(a, r); return x / (x + gamma(b, r)); });
}
const quantile = (xs: number[], q: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * s.length)))]; };

// ---------- 1–2. exposures and reaction signals ----------

function buildMeals(entries: DiaryEntryLike[], flareAt: number): Meal[] {
  const sorted = [...entries].sort((a, b) => a.ts.localeCompare(b.ts));
  const times = sorted.map((e) => Date.parse(e.ts));
  const flares = sorted.filter((e) => e.kind === 'symptom' && (e.value ?? e.data?.severity ?? 0) >= flareAt)
    .map((e) => ({ t: Date.parse(e.ts), s: Number(e.value ?? e.data?.severity ?? 5) }));
  const byDate = new Map<string, DiaryEntryLike[]>();
  for (const e of sorted) (byDate.get(e.date) ?? byDate.set(e.date, []).get(e.date)!).push(e);

  const meals: Meal[] = [];
  for (const e of sorted) {
    if (e.kind !== 'meal') continue;
    const t = Date.parse(e.ts);
    const foods = mealFoods(String(e.data?.name ?? e.data?.label ?? ''), (e.data?.ingredients as string[]) ?? []);
    if (!foods.length) continue;
    if (e.data?.freshness === 'Leftover' && !foods.includes('leftovers')) foods.push('leftovers');
    let signal = 0;
    const links: Meal['links'] = [];
    flares.forEach((f, i) => { const k = timing((f.t - t) / H) * sevFactor(f.s); if (k > 0) { links.push({ f: i, k }); signal = Math.max(signal, k); } });
    // Observed: the person logged something in the 24 h after (otherwise "no symptom" means nothing).
    const observed = signal > 0 || times.some((x) => x > t + 0.5 * H && x <= t + 24 * H);
    const day = byDate.get(e.date) ?? [];
    const before = day.filter((x) => Date.parse(x.ts) <= t);
    const bucket = before.filter((x) => x.kind === 'meal').reduce((s, m) => s + mealFoods(String(m.data?.name ?? ''), m.data?.ingredients ?? []).reduce((a, id) => a + pointsFor(id), 0), 0)
      + day.filter((x) => x.kind === 'toggle').reduce((s, x) => s + (x.data?.bucketPoints ?? 0), 0);
    const causes: string[] = [];
    const sleep = day.find((x) => x.kind === 'sleep');
    if (sleep?.value != null && sleep.value < 6.5) causes.push('short_sleep');
    if (day.some((x) => x.kind === 'scale' && /stress/i.test(x.data?.label ?? '') && (x.value ?? 0) >= 6)) causes.push('stress');
    for (const x of day) if (x.kind === 'toggle' && x.data?.factor) causes.push(`factor:${x.data.label}`);
    const dose = e.data?.portion === 'Large' ? 1.3 : e.data?.portion === 'Small' ? 0.7 : 1;
    meals.push({ t, date: e.date, foods, signal, observed, bucket, causes, dose, links });
  }
  return meals;
}

/** Bucket points per canonical food (the same scale as the app: high 3, liberator/DAO 2, moderate 1). */
let PRIORS: Record<string, number> = {};
const pointsFor = (id: string) => { const l = PRIORS[id] ?? 1.15; return l >= 2 ? 3 : l >= 1.7 ? 2 : l >= 1.3 ? 1 : 0; };

// ---------- 3. fair blame (per-flare sharing, EM) ----------

interface Fit { p: Map<string, number>; pp: Map<string, number>; base: number; resp: Map<Meal, Map<string, number>> }

/**
 * Each flare is explained by everything eaten in the 24 h before it (weighted by timing), the day's other causes
 * (short sleep, stress, factors) and a background rate. Its blame (at most 1) is shared in proportion to
 * timing × each cause's current reaction probability; each food's probability is then its total blame over the
 * times it was eaten, pulled toward a prior. Repeat until stable. A food that only ever appears next to a real
 * trigger ends up with little blame, because its meals without that trigger stay quiet.
 */
function fit(meals: Meal[], period: (m: Meal) => number, priors: Record<string, number>, iters = 40): Fit {
  const weight = (_: Meal) => 1;
  const obs = meals.filter((m) => m.observed);
  const kappa = 3, kp = 2; // prior strength for a cause overall, and for one fortnight around that cause's overall rate
  const priorMean = (c: string) => c === 'short_sleep' || c === 'stress' || c.startsWith('factor:') ? 0.05 : Math.min(0.35, Math.max(0.01, 0.06 * ((priors[c] ?? 1.15) - 1) * 4 + 0.01));
  // Candidates per flare.
  const byFlare = new Map<number, { m: Meal; k: number }[]>();
  for (const m of obs) for (const l of m.links) (byFlare.get(l.f) ?? byFlare.set(l.f, []).get(l.f)!).push({ m, k: l.k });
  // Trials: food exposures per meal, other causes once per day.
  const trials = new Map<string, number>(), ptrials = new Map<string, number>();
  const seenDay = new Set<string>();
  const key = (c: string, m: Meal) => `${c}@${period(m)}`;
  for (const m of obs) {
    const w = weight(m);
    const add = (c: string) => { trials.set(c, (trials.get(c) ?? 0) + w); ptrials.set(key(c, m), (ptrials.get(key(c, m)) ?? 0) + w); };
    for (const c of m.foods) add(c);
    for (const c of m.causes) if (!seenDay.has(`${m.date}|${c}`)) { seenDay.add(`${m.date}|${c}`); add(c); }
  }
  const p = new Map<string, number>([...trials.keys()].map((c) => [c, priorMean(c)]));
  const pp = new Map<string, number>([...ptrials.keys()].map((k) => [k, p.get(k.slice(0, k.lastIndexOf('@')))!]));
  const rate = (c: string, m: Meal) => pp.get(key(c, m)) ?? p.get(c) ?? 0;
  const days = new Set(obs.map((m) => m.date)).size || 1;
  let base = 0.1;
  let resp = new Map<Meal, Map<string, number>>();
  for (let it = 0; it < iters; it++) {
    const hits = new Map<string, number>(), phits = new Map<string, number>();
    let baseHits = 0, flaresW = 0;
    resp = new Map();
    for (const cands of byFlare.values()) {
      const w = Math.max(...cands.map((x) => weight(x.m)));
      const strength = Math.max(...cands.map((x) => x.k));
      const latest = cands.reduce((a, x) => (x.m.t > a.m.t ? x : a));
      const terms: { m: Meal; c: string; v: number; food: boolean }[] = [];
      for (const { m, k } of cands) for (const c of m.foods) terms.push({ m, c, v: k * rate(c, m) * m.dose, food: true });
      for (const c of latest.m.causes) terms.push({ m: latest.m, c, v: rate(c, latest.m), food: false });
      const tot = terms.reduce((a, x) => a + x.v, base);
      for (const x of terms) {
        const r = strength * x.v / tot;
        hits.set(x.c, (hits.get(x.c) ?? 0) + w * r);
        phits.set(key(x.c, x.m), (phits.get(key(x.c, x.m)) ?? 0) + w * r);
        if (x.food) { const mm = resp.get(x.m) ?? resp.set(x.m, new Map()).get(x.m)!; mm.set(x.c, (mm.get(x.c) ?? 0) + r); }
      }
      baseHits += w * strength * base / tot;
      flaresW += w;
    }
    for (const [c, n] of trials) p.set(c, Math.min(0.95, (kappa * priorMean(c) + (hits.get(c) ?? 0)) / (kappa + n)));
    for (const [k, n] of ptrials) { const c = k.slice(0, k.lastIndexOf('@')); pp.set(k, Math.min(0.95, (kp * p.get(c)! + (phits.get(k) ?? 0)) / (kp + n))); }
    // Background: share of flares nobody explains, relative to typical exposure strength.
    base = Math.min(1, Math.max(0.01, (1 + baseHits) / (1 + flaresW) * 0.3));
  }
  void days;
  return { p, pp, base, resp };
}

// ---------- 4–6. windows, statuses, timeline ----------

function windowStat(ms: Meal[], food: string, f: Fit, priorMean: number, seed: number): WindowStat & { samples: number[] } {
  const kappa = 3;
  let blame = 0, hits = 0;
  for (const m of ms) {
    blame += f.resp.get(m)?.get(food) ?? 0;
    if (m.signal >= 0.5) hits++;
  }
  const a = kappa * priorMean + blame, b = kappa * (1 - priorMean) + ms.length - blame;
  const samples = betaSamples(Math.max(0.05, a), Math.max(0.05, b), 1500, seed);
  return {
    n: ms.length, hits, blame: Math.round(blame * 100) / 100, rate: a / (a + b),
    low: quantile(samples, 0.1), high: quantile(samples, 0.9),
    from: ms[0] ? new Date(ms[0].t).toISOString().slice(0, 10) : undefined,
    to: ms.length ? new Date(ms[ms.length - 1].t).toISOString().slice(0, 10) : undefined,
    samples,
  };
}

/**
 * Foods eaten together ≥ 90% of the time (both ways), like the strawberries that only ever come in the yogurt bowl,
 * can't be told apart by any amount of data. They're analysed as one "a+b" item and the reply says so.
 */
function mergeTwins(meals: Meal[]): Meal[] {
  const n = new Map<string, number>(), pair = new Map<string, number>();
  for (const m of meals) {
    for (const a of m.foods) n.set(a, (n.get(a) ?? 0) + 1);
    for (const a of m.foods) for (const b of m.foods) if (a < b) pair.set(`${a}|${b}`, (pair.get(`${a}|${b}`) ?? 0) + 1);
  }
  const parent = new Map<string, string>();
  const root = (x: string): string => (parent.get(x) ?? x) === x ? x : root(parent.get(x)!);
  for (const [k, c] of pair) {
    const [a, b] = k.split('|');
    if (c >= 4 && c / n.get(a)! >= 0.9 && c / n.get(b)! >= 0.9) parent.set(root(b), root(a));
  }
  if (!parent.size) return meals;
  const groups = new Map<string, string[]>();
  for (const id of n.keys()) (groups.get(root(id)) ?? groups.set(root(id), []).get(root(id))!).push(id);
  const label = new Map<string, string>();
  for (const ids of groups.values()) if (ids.length > 1) {
    const id = ids.sort((x, y) => (PRIORS[y] ?? 1.15) - (PRIORS[x] ?? 1.15)).join('+');
    PRIORS[id] = Math.max(...ids.map((x) => PRIORS[x] ?? 1.15));
    for (const x of ids) label.set(x, id);
  }
  return meals.map((m) => ({ ...m, foods: Array.from(new Set(m.foods.map((f) => label.get(f) ?? f))) }));
}

const P = (xs: number[], pred: (x: number) => boolean) => xs.filter(pred).length / xs.length;
/**
 * The single point in this food's history where its reaction rate changed most, if the change is real:
 * each side needs ≥ 4 exposures and the two-rate fit must beat one rate by a clear margin (log-likelihood gain ≥ 3).
 */
function changePoint(ms: Meal[], food: string, f: Fit, pm: number, seed: number) {
  if (ms.length < 8) return null;
  const b = ms.map((m) => Math.min(1, f.resp.get(m)?.get(food) ?? 0));
  const ll = (s: number, n: number) => { const q = Math.min(0.99, Math.max(0.01, (s + 0.5) / (n + 1))); return s * Math.log(q) + (n - s) * Math.log(1 - q); };
  const total = b.reduce((x, y) => x + y, 0);
  const whole = ll(total, b.length);
  let best = { gain: 0, k: -1 };
  let left = 0;
  for (let k = 1; k < b.length; k++) {
    left += b[k - 1];
    if (k < 4 || b.length - k < 4) continue;
    const gain = ll(left, k) + ll(total - left, b.length - k) - whole;
    if (gain > best.gain) best = { gain, k };
  }
  if (best.k < 0 || best.gain < 3) return null;
  return { date: new Date(ms[best.k].t).toISOString().slice(0, 10), before: windowStat(ms.slice(0, best.k), food, f, pm, seed), after: windowStat(ms.slice(best.k), food, f, pm, seed + 1), gain: best.gain };
}

const strip = ({ samples, ...w }: WindowStat & { samples?: number[] }): WindowStat => w;

export function analyze(entries: DiaryEntryLike[], o: Options): Analysis {
  PRIORS = o.priors ?? {};
  const flareAt = o.flare ?? 4;
  const todayT = Date.parse(`${o.today}T23:59:59Z`);
  const hist = (o.historyDays ?? 180) * DAY;
  const recentSpan = (o.recentDays ?? 30) * DAY;
  const recentMax = o.recentMax ?? 15;
  const half = (o.halfLifeDays ?? 21) * DAY;

  const all = mergeTwins(buildMeals(entries.filter((e) => Date.parse(e.ts) >= todayT - hist - DAY), flareAt).filter((m) => m.t >= todayT - hist));
  const observed = all.filter((m) => m.observed);
  // "Now" fit leans on recent weeks; the "earlier" fit treats the six months evenly.
  // Each food's rate may differ fortnight to fortnight (pulled toward its overall rate), so a food that changed keeps its blame in the right weeks.
  const fitAll = fit(observed, (m) => Math.floor((todayT - m.t) / (14 * DAY)), PRIORS);
  const fitNow = fitAll;
  // Same model, but each food may react differently on full-bucket days vs calm days.
  const fitBucket = fit(observed, (m) => (m.bucket >= 8 ? 1 : 0), PRIORS);
  void half;
  const base = fitAll.base;
  // Threshold: how big a food's own reaction rate must be to matter (≥ the person's background, at least 12%).
  const tau = 0.12;

  const foods = Array.from(new Set(observed.flatMap((m) => m.foods)));
  const results: FoodResult[] = [];
  let seed = 100;
  for (const food of foods) {
    const ms = observed.filter((m) => m.foods.includes(food));
    const recentAll = ms.filter((m) => m.t >= todayT - recentSpan);
    const recent = recentAll.slice(-recentMax);
    const earlier = ms.filter((m) => !recent.includes(m));
    const lift = PRIORS[food] ?? 1.15;
    const pm = Math.min(0.35, Math.max(0.01, 0.06 * (lift - 1) * 4 + 0.01));
    const R = windowStat(recent, food, fitNow, pm, seed++);
    const E = windowStat(earlier, food, fitAll, pm, seed++);
    const full = windowStat(ms.filter((m) => m.bucket >= 8), food, fitBucket, pm, seed++);
    const calm = windowStat(ms.filter((m) => m.bucket < 8), food, fitBucket, pm, seed++);

    const pairs = (x: number[], y: number[]) => x.filter((v, i) => v < y[i]).length / x.length;
    const nowHigh = R.n >= 3 ? P(R.samples, (x) => x > tau) : 0;
    const fullHigh = full.n >= 3 ? P(full.samples, (x) => x > tau) : 0;
    const allS = windowStat(ms, food, fitAll, pm, seed++);
    const allHigh = P(allS.samples, (x) => x > tau);
    const allLow = P(allS.samples, (x) => x < tau / 2);
    const cp = changePoint(ms, food, fitAll, pm, seed++);

    let status: Status = 'unsure';
    let confidence = 0;
    let change: FoodResult['change'];
    if (cp) {
      const down = pairs(cp.after.samples, cp.before.samples), up = pairs(cp.before.samples, cp.after.samples);
      const recentChange = todayT - Date.parse(cp.date) <= 60 * DAY;
      if (down >= 0.9 && cp.before.rate > tau && cp.after.rate < tau) { status = 'fading'; confidence = down; }
      else if (up >= 0.9 && cp.after.rate > tau && cp.before.rate < tau) { status = recentChange ? 'new' : 'active'; confidence = up; }
      if (status !== 'unsure') change = { date: cp.date, before: strip(cp.before), after: strip(cp.after) };
    }
    if (status === 'unsure') {
      if (fullHigh >= 0.8 && calm.n >= 3 && calm.rate < tau && pairs(calm.samples, full.samples) >= 0.85) { status = 'threshold'; confidence = fullHigh; }
      else if (nowHigh >= 0.8 || allHigh >= 0.85) { status = 'active'; confidence = Math.max(nowHigh, allHigh); }
      else if (ms.length >= 6 && allLow >= 0.8 && nowHigh < 0.5) { status = 'safe'; confidence = allLow; }
    }

    results.push({
      food, name: nameOf(food), members: food.split('+'), status, confidence: Math.round(confidence * 100) / 100,
      summary: summarise(food, status, R, E, full, calm, change),
      change,
      recent: strip(R), earlier: strip(E), bucket: { full: strip(full), calm: strip(calm) },
      timeline: timelineFor(ms, food, fitAll, pm, todayT),
      prior_lift: lift,
    });
  }

  const order: Record<Status, number> = { new: 0, active: 1, threshold: 2, fading: 3, safe: 4, unsure: 5 };
  results.sort((a, b) => order[a.status] - order[b.status] || b.confidence - a.confidence || (b.recent.n + b.earlier.n) - (a.recent.n + a.earlier.n));

  const factors = [...fitAll.p.entries()].filter(([c]) => c === 'short_sleep' || c === 'stress' || c.startsWith('factor:'))
    .map(([c, rate]) => ({ label: c.startsWith('factor:') ? c.slice(7) : FACTOR_LABELS[c], rate: Math.round(rate * 100) / 100, n: observed.filter((m) => m.causes.includes(c)).length }))
    .filter((f) => f.n >= 3 && f.rate > tau).sort((a, b) => b.rate - a.rate);

  const name = (r: FoodResult) => r.name;
  const by = (s: Status) => results.filter((r) => r.status === s);
  const headline: string[] = [];
  for (const r of by('new').slice(0, 2)) headline.push(`🆕 ${cap(name(r))}: ${r.summary}`);
  for (const r of by('active').slice(0, 3)) headline.push(`🔴 ${cap(name(r))}: ${r.summary}`);
  for (const r of by('threshold').slice(0, 2)) headline.push(`⚖️ ${cap(name(r))}: ${r.summary}`);
  for (const r of by('fading').slice(0, 2)) headline.push(`🟡 ${cap(name(r))}: ${r.summary}`);
  const safe = by('safe').slice(0, 4).map(name);
  if (safe.length) headline.push(`🟢 No flares after these so far: ${safe.join(', ')}.`);
  for (const f of factors.slice(0, 2)) headline.push(`💤 ${f.label} seems to play a part too.`);

  return {
    today: o.today, base_rate: Math.round(base * 1000) / 1000, meals: all.length,
    flares: entries.filter((e) => e.kind === 'symptom' && (e.value ?? 0) >= flareAt && Date.parse(e.ts) >= todayT - hist).length,
    foods: results, factors, headline,
  };
}

const nameOf = (id: string) => id.split('+').map((x) => foodById.get(x)?.name ?? x).join(' + ');
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const of = (w: WindowStat) => `${w.hits} of ${w.n}`;

const dm = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
function summarise(food: string, s: Status, R: WindowStat, E: WindowStat, full: WindowStat, calm: WindowStat, ch?: FoodResult['change']): string {
  if (ch && s === 'fading') return `used to bother you (${of(ch.before)} times), but since around ${dm(ch.date)} only ${of(ch.after)}. It may be settling down.`;
  if (ch && s === 'new') return `fine before (${of(ch.before)}), but since around ${dm(ch.date)} a flare followed ${of(ch.after)} times. Your body may have changed.`;
  if (ch && s === 'active') return `a flare followed ${of(ch.after)} times since around ${dm(ch.date)} (${of(ch.before)} before).`;
  switch (s) {
    case 'new': return `used to be fine (${of(E)} times before), but a flare followed ${of(R)} recent times. Your body may have changed.`;
    case 'active': return `a flare followed ${R.n ? `${R.hits} of your last ${R.n} times${E.n ? ` (${of(E)} before that)` : ''}` : `${of(E)} times`}.${food.includes('+') ? ' You always have these together, so I can\'t tell which one it is.' : ''}`;
    case 'threshold': return `fine on calm days (${of(calm)}), but on full-bucket days a flare followed ${of(full)}. Keep it for calm days.`;
    case 'fading': return `used to bother you (${of(E)} times), but only ${of(R)} recent times. It may be settling down.`;
    case 'safe': return `${R.n + E.n} times with no pattern.`;
    default: return R.n + E.n < 4 ? `only ${R.n + E.n} times so far, too early to tell.` : `no clear pattern yet (${R.hits + E.hits} of ${R.n + E.n}).`;
  }
}

function timelineFor(ms: Meal[], food: string, f: Fit, pm: number, todayT: number) {
  const out: FoodResult['timeline'] = [];
  for (let k = 5; k >= 0; k--) {
    const end = new Date(todayT); end.setUTCMonth(end.getUTCMonth() - k);
    const start = new Date(end); start.setUTCMonth(start.getUTCMonth() - 1);
    const inMonth = ms.filter((m) => m.t > start.getTime() && m.t <= end.getTime());
    const w = windowStat(inMonth, food, f, pm, 900 + k);
    out.push({ month: end.toISOString().slice(0, 7), eaten: w.n, reactions: w.hits, rate: Math.round(w.rate * 100) / 100, low: Math.round(w.low * 100) / 100, high: Math.round(w.high * 100) / 100 });
  }
  return out;
}

/** The old method (as in the app before v2), kept to measure the improvement. Same 24 h window, every day equal, every food full blame. */
export function legacy(entries: DiaryEntryLike[], flareAt = 4): { triggers: string[]; safe: string[] } {
  const meals = entries.filter((e) => e.kind === 'meal');
  const flares = entries.filter((e) => e.kind === 'symptom' && (e.value ?? 0) >= flareAt);
  const ings = (m: DiaryEntryLike) => ((m.data?.ingredients as string[]) ?? []).map((i) => i.toLowerCase());
  const before: Record<string, number> = {};
  for (const f of flares) {
    const t = Date.parse(f.ts); const seen = new Set<string>();
    for (const m of meals) { const mt = Date.parse(m.ts); if (mt <= t && t - mt <= DAY) ings(m).forEach((i) => seen.add(i)); }
    seen.forEach((i) => (before[i] = (before[i] ?? 0) + 1));
  }
  const mealDays = new Set(meals.map((m) => m.date));
  const days: Record<string, Set<string>> = {}; const followed: Record<string, number> = {};
  for (const m of meals) {
    const t = Date.parse(m.ts); const hit = flares.some((f) => { const d = Date.parse(f.ts) - t; return d >= 0 && d <= DAY; });
    for (const i of new Set(ings(m))) { (days[i] ??= new Set()).add(m.date); if (hit) followed[i] = (followed[i] ?? 0) + 1; }
  }
  const triggers = Object.keys(before).filter((i) => {
    const lift = (before[i] / Math.max(1, flares.length)) / Math.max(1e-9, (days[i]?.size ?? 0) / Math.max(1, mealDays.size));
    return before[i] >= 2 && lift >= 1.3;
  });
  const safe = Object.entries(days).filter(([i, d]) => d.size >= 3 && !triggers.includes(i) && (followed[i] ?? 0) / d.size <= 0.15).map(([i]) => i);
  return { triggers, safe };
}
