import { readReviewText, REVIEW_ASK, splitRating, thanks as reviewThanks } from './review.js';
import { randomUUID } from 'node:crypto';
import { analyze } from './engine/analyze.js';
import { reportToken } from './token.js';
const SITE = 'https://histalog-text.vercel.app';
import { canonical } from './engine/foods.js';
import { tablePriors } from './engine/priors.js';
import { explain, explainIngredient, ingredientPoints, splitIngredients, type HistamineClass } from './histamine.js';
import { menuList, parse, severityWords, type Parsed, type ParsedMeal, type ParsedSymptom } from './parse.js';
import type { NebiusTelemetry } from './nebius.js';
import { addDays, clock, gap, localDate, localMinute } from './time.js';

/** One diary row, in the same shape the HistaLog app syncs (sync_rows.data for kind 'entry'). */
export interface DiaryEntry {
  uid: string;
  kind: string;
  date: string;
  ts: string;
  value: number | null;
  data: any;
}

export interface Texter {
  senderHash: string;
  chatId: string | null;
  diaryId: string;
  linked: boolean;
  consentAt: string | null;
  stoppedAt: string | null;
  triggers: string[];
  /** Local hour for the opt-in evening check-in; null = off. */
  remindHour?: number | null;
  /** When we last asked for a review (once, after a few logs). */
  reviewAskedAt?: string | null;
  /** After a bare REVIEW, the next plain message (until this time) is taken as the review. */
  reviewWaitUntil?: string | null;
}

export type Effect =
  | { type: 'put'; uid: string; entry: Omit<DiaryEntry, 'uid'> }
  | { type: 'delete'; uid: string }
  | { type: 'texter'; patch: Partial<Texter> }
  | { type: 'erase' }
  | { type: 'link'; diaryId: string }
  /** A review of HistaLog; saved without the diary, and on any channel, even before START. */
  | { type: 'review'; rating: number | null; body: string; show: boolean };

export interface BrainInput {
  text: string;
  now: Date;
  tz: string;
  texter: Texter | null;
  /** The last ~30 days of this diary. */
  entries: DiaryEntry[];
  /** Looks up an app invite code; returns the diary id, or null. */
  linkDiary?: (code: string) => Promise<string | null>;
  /** Swap the model call (tests and the offline demo). */
  parser?: (text: string, when?: { now: Date; tz: string }) => Promise<{ parsed: Parsed; telemetry: NebiusTelemetry | null }>;
}

export interface BrainResult {
  reply: string;
  intent: string;
  effects: Effect[];
  telemetry: NebiusTelemetry | null;
}

const FLARE = 4;
/** How long after a meal a flare still counts as "after it". */
const WINDOW_MS = 6 * 3600000;
const EMERGENCY = /can'?t breathe|cannot breathe|struggling to breathe|throat (?:is )?(?:closing|swelling|tight)|tongue (?:is )?swell|lips? (?:are |is )?swell|anaphyla|fainted|passing out/i;
const EMERGENCY_TEXT = '⚠️ Trouble breathing, or swelling of your lips, tongue or throat, can be an emergency. Use your adrenaline pen if you have one and call 999 (UK), 112 (EU) or 911 (US) now.';

/** Shown the first few times someone sees the bucket, and when they ask what it is. */
export const BUCKET_WHAT = '🪣 The bucket adds up today’s higher-histamine food, short sleep and other extras, from 0 to 10. Most people react when it’s nearly full, so a low bucket means room to spare.';

/** Shown before anything is saved: START is the person's explicit consent to keep health logs. */
export const CONSENT = 'Reply START to agree that HistaLog keeps what you text about food and symptoms to run your diary (16+). Nothing is saved until you do. Privacy: histalog.vercel.app/privacy.html';

export const HELP = [
  'Hi, I’m HistaLog 🌿 your histamine diary, right here in your messages.',
  'Just text me like a friend:',
  '• “oats and blueberries for breakfast”',
  '• “itchy skin, about a 6”',
  '• “can I have avocado?”, or a menu: “risotto, salmon or pizza?”',
  '• “how’s today?”, “my triggers” or “my chart”',
  '• REMIND ON for a gentle check-in each evening',
  '• REVIEW + a few words to tell us what you think',
  'I keep score of your histamine bucket as you go and spot your personal triggers over time.',
  BUCKET_WHAT,
  'UNDO removes the last log. LINK + code syncs with the HistaLog app. STOP pauses, DELETE erases everything. Not medical advice.',
].join('\n');

const ICON: Record<HistamineClass, string> = { high: '🔴', liberator: '🟠', dao_blocker: '🟠', medium: '🟡', low: '🟢' };
const VERDICT: Record<HistamineClass, string> = {
  high: 'often listed as high in histamine',
  liberator: 'often listed as a histamine liberator, so IT may make your body release more histamine',
  dao_blocker: 'often listed as a DAO blocker, so IT may slow the enzyme that clears histamine',
  medium: 'often listed as moderate in histamine; many people manage a small portion',
  low: 'usually listed as low in histamine, often a gentler choice',
};
const RANK: Record<HistamineClass, number> = { high: 4, liberator: 3, dao_blocker: 3, medium: 1, low: 0 };
const RISKY = (c: HistamineClass) => c === 'high' || c === 'liberator' || c === 'dao_blocker';

const SWAPS: [RegExp, string][] = [
  [/pizza/, 'a white pizza with fresh mozzarella and no tomato'],
  [/cheddar|parmesan|aged cheese|brie|gouda|cheese/, 'fresh mozzarella, ricotta or cream cheese'],
  [/tomato|bolognese|marinara|pasta sauce/, 'an olive oil, garlic and herb sauce'],
  [/wine|beer|prosecco|champagne|cider/, 'sparkling water with fresh lime or a mocktail'],
  [/chocolate|cocoa/, 'carob or a fresh pear'],
  [/strawberr|orange|citrus|banana|pineapple/, 'blueberries, apple, pear or melon'],
  [/avocado/, 'olive oil or a little butter'],
  [/prawn|shrimp|shellfish|crab|lobster|mussel|oyster|squid/, 'freshly cooked white fish or chicken'],
  [/peanut|cashew|walnut|pecan/, 'pumpkin or sunflower seeds'],
  [/sourdough|bread|toast|naan/, 'fresh yeast-free bread, rice cakes or oatcakes'],
  [/spinach/, 'courgette, lettuce or broccoli'],
  [/tuna|mackerel|sardine|smoked|canned fish|tinned fish/, 'freshly cooked fish or chicken'],
  [/salami|bacon|ham|sausage|pepperoni|chorizo/, 'freshly cooked chicken or turkey'],
  [/coffee|espresso|latte/, 'one cup with food, or a herbal tea'],
  [/tea|chai|matcha/, 'rooibos, chamomile or peppermint tea'],
  [/yogurt|yoghurt|kefir|curd/, 'fresh milk or a coconut yogurt'],
  [/soy sauce|miso/, 'coconut aminos'],
  [/leftover/, 'freshly cooked, or portions frozen right after cooking'],
];
const swapFor = (s: string) => SWAPS.find(([re]) => re.test(s))?.[1];

// ---------- diary maths ----------

const ingredientsOf = (e: DiaryEntry): string[] => [...((e.data?.ingredients as string[]) ?? [])];
const meals = (es: DiaryEntry[]) => es.filter((e) => e.kind === 'meal');
const symptoms = (es: DiaryEntry[]) => es.filter((e) => e.kind === 'symptom');

/** Same scoring as the app: food points + "anything different today" factors + short sleep. */
export function bucketFor(entries: DiaryEntry[], date: string): number {
  const day = entries.filter((e) => e.date === date);
  const food = meals(day).flatMap(ingredientsOf).reduce((s, i) => s + ingredientPoints(i), 0);
  const other = day.filter((e) => e.kind === 'toggle').reduce((s, e) => s + (e.data?.bucketPoints ?? 0), 0);
  const sleep = day.find((e) => e.kind === 'sleep');
  const sleepPts = sleep?.value != null ? Math.min(6, Math.max(0, 7.5 - sleep.value) * 2) : 0;
  return Math.round((food + other + sleepPts) * 10) / 10;
}

export function bucketLine(b: number, label = 'today'): string {
  const shown = Math.min(10, Math.round(b));
  const word = b >= 10 ? 'full' : b >= 8 ? 'nearly full' : b >= 4 ? 'filling up' : 'low';
  return `🪣 Bucket ${label}: ${shown} of 10, ${word}.`;
}
const dayLabel = (date: string, ctx: BrainInput) => {
  const today = localDate(ctx.now, ctx.tz);
  return date === today ? 'today' : date === addDays(today, -1) ? 'yesterday' : `on ${date}`;
};

/** Risky ingredients of a list, with their class, riskiest first. */
function risky(ings: string[]): { word: string; cls: HistamineClass }[] {
  const out = new Map<string, HistamineClass>();
  for (const i of ings) {
    const ex = explainIngredient(i);
    if (RISKY(ex.cls)) out.set(i, ex.cls);
  }
  return [...out].map(([word, cls]) => ({ word, cls })).sort((a, b) => RANK[b.cls] - RANK[a.cls]);
}

export interface TriggerStat { food: string; eaten: number; followed: number }

/** For each food: how often it was eaten, and how often a symptom ≥ FLARE followed within 20 min – 6 hours. */
export function triggerStats(entries: DiaryEntry[]): { stats: TriggerStat[]; flareCount: number; mealCount: number } {
  const ms = meals(entries);
  const flares = symptoms(entries).filter((s) => (s.value ?? s.data?.severity ?? 0) >= FLARE);
  const map = new Map<string, TriggerStat>();
  for (const m of ms) {
    const t = Date.parse(m.ts);
    const hit = flares.some((s) => {
      const d = Date.parse(s.ts) - t;
      return d >= 20 * 60000 && d <= WINDOW_MS;
    });
    for (const food of new Set(ingredientsOf(m))) {
      const st = map.get(food) ?? { food, eaten: 0, followed: 0 };
      st.eaten++;
      if (hit) st.followed++;
      map.set(food, st);
    }
  }
  return { stats: [...map.values()], flareCount: flares.length, mealCount: ms.length };
}

function personalStat(food: string, entries: DiaryEntry[]): TriggerStat | null {
  const f = food.toLowerCase().replace(/(es|s)$/, '');
  const st = triggerStats(entries).stats.find((s) => s.food === food || s.food.includes(f) || f.includes(s.food));
  return st && st.eaten >= 2 ? st : null;
}

function personalLine(food: string, entries: DiaryEntry[]): string | null {
  const st = personalStat(food, entries);
  if (!st) return null;
  if (st.followed === 0) return `Your diary: you’ve had ${st.food} ${st.eaten} times with no flare after. 👍`;
  return `Your diary: you’ve had ${st.food} ${st.eaten} times and a flare followed ${st.followed} of them.`;
}

// ---------- handlers ----------

function mealTypeFor(minute: number): ParsedMeal['type'] {
  if (minute < 11 * 60) return 'breakfast';
  if (minute < 15 * 60 + 30) return 'lunch';
  if (minute < 18 * 60) return 'snack';
  return 'dinner';
}

/** Risky words of a meal: its ingredients, or the dish itself if no ingredient explains it. */
function mealRisks(name: string, ings: string[]): { word: string; cls: HistamineClass }[] {
  const r = risky(ings);
  const n = name.toLowerCase();
  const ex = explainIngredient(n);
  // The dish name counts when it names the risky food itself ("red wine"), not when it's a guess about a dish ("curry" → tomato).
  const named = RISKY(ex.cls) && ex.because.some((w) => n.includes(w)) ? [{ word: ex.because[0], cls: ex.cls }] : [];
  if (r.length || ings.filter((i) => i !== n).length) return [...named.filter((x) => !r.some((y) => y.word === x.word)), ...r].sort((a, b) => RANK[b.cls] - RANK[a.cls]);
  return RISKY(ex.cls) ? [{ word: ex.because[0] ?? name, cls: ex.cls }] : [];
}
const up = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
const say = (w: string) => (w === 'leftover' ? 'leftovers' : w);

function logMeals(ms: ParsedMeal[], ctx: BrainInput, entries: DiaryEntry[], effects: Effect[]): string {
  const lines: string[] = [];
  const allBad: { word: string; cls: HistamineClass }[] = [];
  const allWords: string[] = [];
  let date = localDate(ctx.now, ctx.tz);
  for (const m of ms) {
    const at = new Date(ctx.now.getTime() - m.minutesAgo * 60000);
    date = localDate(at, ctx.tz);
    const type = m.type ?? mealTypeFor(localMinute(at, ctx.tz));
    const ingredients = Array.from(new Set([...(m.ingredients.length ? m.ingredients : splitIngredients(m.name)), ...(m.leftover ? ['leftover'] : [])]));
    const name = m.name.charAt(0).toUpperCase() + m.name.slice(1);
    const bad = mealRisks(m.name, ingredients);
    // Keep the risky food the name itself names ("wine") in the ingredients, so the bucket (here and in the app) counts it.
    for (const x of bad) if (!ingredients.includes(x.word) && m.name.toLowerCase().includes(x.word)) ingredients.push(x.word);
    allBad.push(...bad);
    allWords.push(m.name, ...ingredients);
    const uid = `txt:${randomUUID()}`;
    const entry = {
      kind: 'meal', date, ts: at.toISOString(), value: null,
      data: { label: name, name, ingredients, meal: type, via: 'text', ...(bad.length ? { cautions: [`Higher-histamine: ${bad.map((x) => say(x.word)).join(', ')}`] } : {}) },
    };
    entries.push({ uid, ...entry });
    effects.push({ type: 'put', uid, entry });
    const showIngs = ingredients.filter((i) => i !== m.name.toLowerCase());
    lines.push(`✅ Logged ${type} at ${clock(at, ctx.tz)}: ${name}${showIngs.length ? ` (${showIngs.slice(0, 8).join(', ')})` : ''}.`);
  }
  const seen = new Set<string>();
  const uniq = allBad.filter((x) => !seen.has(x.word) && seen.add(x.word));
  const highs = uniq.filter((b) => b.cls === 'high').map((b) => say(b.word));
  const libs = uniq.filter((b) => b.cls !== 'high').map((b) => say(b.word));
  if (highs.length) lines.push(`🔴 ${up(list(highs))} ${highs.length > 1 || highs[0].endsWith('s') ? 'are' : 'is'} often listed as high in histamine.`);
  if (libs.length) lines.push(`🟠 ${up(list(libs))} can raise histamine too.`);
  if (!uniq.length) {
    const mid = Array.from(new Set(allWords.filter((w) => explain(w).cls === 'medium'))).slice(0, 3);
    lines.push(mid.length ? `🟡 Mostly gentle. ${up(list(mid))} ${mid.length > 1 ? 'are' : 'is'} moderate, fine for many in small amounts.` : '🟢 Nothing high-histamine in there. Nice.');
  }
  const words = allWords.join(' ');
  const mine = ctx.texter?.triggers.filter((t) => words.includes(t)) ?? [];
  if (mine.length) lines.push(`❗ You told me you react to ${list(mine)}.`);
  const b = bucketFor(entries, date);
  lines.push(bucketLine(b, dayLabel(date, ctx)) + (b >= 8 && date === localDate(ctx.now, ctx.tz) ? ' Keep the next meal fresh and simple: rice, fresh chicken, courgette.' : ''));
  return lines.join('\n');
}

const sevText = (n: number) => `${n} out of 10`;

function logSymptoms(syms: ParsedSymptom[], ctx: BrainInput, entries: DiaryEntry[], effects: Effect[], justLogged: Set<string>): string {
  const s = syms[0];
  let minutesAgo = s.minutesAgo;
  // "woke up with…" / "this morning" with no time given: put it at 7am.
  const nowMin = localMinute(ctx.now, ctx.tz);
  if (!minutesAgo && /woke up|waking up|this morning|overnight/i.test(ctx.text) && nowMin > 9 * 60) minutesAgo = nowMin - 7 * 60;
  const at = new Date(ctx.now.getTime() - minutesAgo * 60000);
  const date = localDate(at, ctx.tz);
  // Plain words ("slightly", "a bit", "awful") beat the model's middle-of-the-road guess when no number was given.
  const words = severityWords(ctx.text);
  const logged = syms.map((x, i) => {
    const sev = words ? words.n : x.severity;
    const severity = sev ?? 5;
    const xAt = i === 0 ? at : new Date(ctx.now.getTime() - (x.minutesAgo || minutesAgo) * 60000);
    const uid = `txt:${randomUUID()}`;
    const entry = {
      kind: 'symptom', date: localDate(xAt, ctx.tz), ts: xAt.toISOString(), value: severity,
      data: { label: x.label, severity, areas: x.areas, context: [], via: 'text', ...(sev == null || words ? { guessed: true } : {}) },
    };
    entries.push({ uid, ...entry });
    effects.push({ type: 'put', uid, entry });
    return { label: x.label.toLowerCase(), severity, guessed: sev == null };
  });
  const uids = new Set(effects.slice(-syms.length).map((e) => (e.type === 'put' ? e.uid : '')));
  const severity = Math.max(...logged.map((l) => l.severity));
  const what = logged.length === 1
    ? `${logged[0].label}, ${sevText(logged[0].severity)},`
    : `${list(logged.map((l) => `${l.label} (${sevText(l.severity)})`))}`;
  const why = words ? ` I went by “${words.word}”: reply with a number from 1 to 10 if that’s off.`
    : logged.some((l) => l.guessed) ? ' I’ve put 5 out of 10 for now: reply with a number from 1 to 10 to change it.' : '';
  const lines = [`📝 Logged ${what} at ${clock(at, ctx.tz)}.${why}`];
  // Meals in the 6 h before (people often log the meal and the symptom together), riskiest and closest first.
  const t = at.getTime();
  const before = meals(entries)
    .map((m) => ({ m, d: t - Date.parse(m.ts) }))
    .filter(({ m, d }) => d >= 0 && (d <= WINDOW_MS || (justLogged.has(m.uid) && d <= 24 * 3600000)))
    .map(({ m, d }) => ({ m, d, bad: mealRisks(m.data?.name ?? '', ingredientsOf(m)) }))
    .sort((a, b) => (b.bad.length ? RANK[b.bad[0].cls] : 0) - (a.bad.length ? RANK[a.bad[0].cls] : 0) || a.d - b.d);
  let top = before[0];
  if (!top?.bad.length) {
    // Nothing risky in the last 6 h: look back overnight (up to 14 h) for a risky meal.
    const late = meals(entries)
      .map((m) => ({ m, d: t - Date.parse(m.ts) }))
      .filter(({ d }) => d > WINDOW_MS && d <= 14 * 3600000)
      .map(({ m, d }) => ({ m, d, bad: mealRisks(m.data?.name ?? '', ingredientsOf(m)) }))
      .filter((x) => x.bad.length)
      .sort((a, b) => a.d - b.d)[0];
    if (late) top = late;
  }
  if (top && top.bad.length) {
    lines.push(`🔎 Possible link: ${top.m.data?.name ?? 'your meal'} ${gap(top.d)} before (${list(top.bad.slice(0, 3).map((b) => say(b.word)))}).`);
    const p = personalLine(top.bad[0].word, entries.filter((e) => !uids.has(e.uid)));
    if (p) lines.push(p);
  } else if (top) {
    lines.push(`🔎 Your last meal (${top.m.data?.name ?? 'meal'}, ${gap(top.d)} before) looks low-histamine, so this may be something else: sleep, stress, heat or your cycle can fill the bucket too.`);
  } else if (meals(entries).some((m) => t - Date.parse(m.ts) >= 0 && t - Date.parse(m.ts) <= 24 * 3600000)) {
    lines.push('🔎 Nothing you logged before it looks high-histamine, so this may be something else: sleep, stress, heat or your cycle can fill the bucket too.');
  } else {
    lines.push('Text me what you ate in the last few hours and I’ll look for the link.');
  }
  lines.push(bucketLine(bucketFor(entries, date), dayLabel(date, ctx)));
  if (severity >= 7) lines.push('Be gentle with yourself: water, a cool shower and a calm hour can help. If it gets worse, call your GP or 111.');
  return lines.join('\n');
}

function answerAsk(a: { food: string; ingredients: string[] }, ctx: BrainInput, entries: DiaryEntry[]): string {
  const own = explain(a.food);
  const parts = a.ingredients.map((i) => ({ i, ...explain(i) }));
  const worstPart = parts.filter((p) => p.cls !== 'low').sort((x, y) => RANK[y.cls] - RANK[x.cls])[0];
  const cls: HistamineClass = worstPart && RANK[worstPart.cls] > RANK[own.cls] ? worstPart.cls : own.cls;
  const because = Array.from(new Set([...own.because, ...parts.filter((p) => RISKY(p.cls)).map((p) => p.i)])).slice(0, 3);
  const name = a.food.charAt(0).toUpperCase() + a.food.slice(1);
  const are = /[^s]s$/i.test(a.food.trim()) ? 'are' : 'is';
  const food = a.food.toLowerCase();
  const why = because.filter((w) => !food.includes(w) && !w.includes(food.replace(/s$/, '')));
  const lines = [`${ICON[cls]} ${name} ${are} ${VERDICT[cls].replace('IT', are === 'are' ? 'they' : 'it')}.${why.length ? ` It has ${list(why.map(say))} in it.` : ''}`];
  if (cls === 'low' && !own.known && !parts.some((p) => p.known)) lines[0] = `⚪ ${name} ${are === 'are' ? 'aren’t' : 'isn’t'} in my food list, and there isn’t enough evidence for me to rate ${are === 'are' ? 'them' : 'it'}, so I won’t guess. In general fresh foods are gentler than aged, fermented or leftover ones: try a small portion on a calm day and tell me how you feel.`;
  const mine = ctx.texter?.triggers.filter((t) => [a.food, ...a.ingredients].join(' ').includes(t)) ?? [];
  if (mine.length) lines.push(`❗ You told me you react to ${list(mine)}.`);
  const deep = deepLine(a.food, entries, localDate(ctx.now, ctx.tz)) ?? (because[0] ? deepLine(because[0], entries, localDate(ctx.now, ctx.tz)) : null);
  const p = deep?.line ?? personalLine(a.food, entries) ?? (because[0] ? personalLine(because[0], entries) : null);
  if (p) lines.push(p);
  const b = bucketFor(entries, localDate(ctx.now, ctx.tz));
  const st = personalStat(a.food, entries) ?? (because[0] ? personalStat(because[0], entries) : null);
  const looksLikeTrigger = deep ? deep.trigger : !!st && st.followed >= 2 && st.followed / st.eaten >= 0.5;
  if (looksLikeTrigger || mine.length) {
    lines.push('That looks like one of your triggers, so I’d skip it for now.');
    const swap = swapFor([a.food, ...because].join(' '));
    if (swap) lines.push(`💡 Gentler swap: ${swap}.`);
  } else if (RISKY(cls)) {
    const swap = swapFor([a.food, ...because].join(' '));
    lines.push(b >= 8 ? `Your bucket is already at ${Math.min(10, Math.round(b))} of 10 today, so I’d save it for another day.` : b >= 4 ? `Your bucket is at ${Math.round(b)} of 10 today, so keep it small if you do.` : 'Your bucket is low today, so a small portion is less likely to tip it over.');
    if (swap) lines.push(`💡 Gentler swap: ${swap}.`);
  } else if (cls === 'medium' && b >= 8) {
    lines.push(`Your bucket is at ${Math.min(10, Math.round(b))} of 10 today, so go easy.`);
  }
  return lines.join('\n');
}

/** Things a kitchen can usually leave off or put on the side. */
const REMOVABLE = /cheese|parmesan|cheddar|vinegar|dressing|soy sauce|olive|mushroom|spinach|avocado|chocolate|lemon|lime|orange|walnut|cashew|ketchup|mayo|bacon|ham|salami|chorizo|anchov|wine|tomato sauce|sun.?dried|pickle|sauerkraut|kimchi/;

/** Rank 2+ dishes from a menu: personal triggers last, then by histamine load; one line each. */
export function answerMenu(dishes: { food: string; ingredients: string[] }[], ctx: BrainInput, entries: DiaryEntry[]): string {
  const date = localDate(ctx.now, ctx.tz);
  const b = bucketFor(entries, date);
  const rated = dishes.slice(0, 10).map((a, i) => {
    const own = explain(a.food);
    const parts = a.ingredients.map((x) => ({ x, ...explainIngredient(x) }));
    const all = [{ x: a.food, ...own }, ...parts];
    const cls = all.reduce<HistamineClass>((c, p) => (RANK[p.cls] > RANK[c] ? p.cls : c), 'low');
    const raw = Array.from(new Set([...own.because, ...parts.filter((p) => RISKY(p.cls)).map((p) => p.x)]));
    // "parmesan" and "parmesan cheese" are one thing; keep the shorter, and don't repeat the dish's own name.
    const bad = raw.filter((w) => !a.food.includes(w) && !raw.some((o) => o !== w && w.includes(o)));
    const mild = parts.filter((p) => p.cls === 'medium').map((p) => p.x);
    const mine = ctx.texter?.triggers.filter((t) => [a.food, ...a.ingredients, ...raw].join(' ').includes(t)) ?? [];
    const deep = [a.food, ...bad].map((f) => ({ f, d: deepLine(f, entries, date) })).find((r) => r.d?.trigger);
    const personal = mine[0] ?? deep?.f ?? null;
    const score = (personal ? 100 : 0) + RANK[cls] * 10 + bad.length * 2 + mild.length + i * 0.01;
    const named = raw.filter((w) => a.food.includes(w) && RISKY(explainIngredient(w).cls)); // the risky part is the dish itself ("tuna niçoise")
    return { a, cls, bad: [...named, ...bad], mild, personal, score, fixable: !named.length };
  });
  rated.sort((x, y) => x.score - y.score);
  const name = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const lines = [`🍽️ Gentlest first, for you today (${bucketLine(b).replace(/^🪣 Bucket today: /, 'bucket ').replace(/\.$/, '')}):`];
  rated.forEach((r, i) => {
    let why = '';
    if (r.personal) why = `❗ has ${say(r.personal)}, which looks like one of your triggers. Skip it.`;
    else if (r.fixable && r.bad.length === 1 && r.a.ingredients.length >= 3 && REMOVABLE.test(r.bad[0])) why = `has ${say(r.bad[0])}; ask for it without.`;
    else if (r.bad.length) why = `${list(r.bad.slice(0, 3).map(say))}${RISKY(r.cls) && b >= 8 ? '. Not today.' : '.'}`;
    else if (r.mild.length) why = `${list(r.mild.slice(0, 2))} ${r.mild.length > 1 ? 'are' : 'is'} medium, fine if fresh.`;
    else if (i === 0) why = 'fresh and simple.';
    lines.push(`${i + 1}. ${r.personal ? '⛔' : ICON[r.cls]} ${name(r.a.food)}${why ? `: ${why}` : ''}`);
  });
  const safe = rated.filter((r) => !r.personal && !RISKY(r.cls)).length;
  if (!safe) lines.push('Nothing here is truly gentle. Pick the top one, ask for sauces and cheese on the side, and keep the portion small.');
  else {
    const green = rated.some((r) => !r.personal && r.cls === 'low');
    lines.push(b >= 8 ? 'Your bucket is nearly full, so stick to the top pick.' : b >= 4 ? (green ? 'Your bucket is filling up, so the 🟢 ones are your best bets.' : 'Your bucket is filling up, so the top pick is your best bet.') : rated.some((r) => !r.personal && r.cls === 'medium') ? 'Your bucket is low, so a 🟡 one is fine in a normal portion.' : 'Your bucket is low, so you have some room, but the top picks are still the gentlest.');
  }
  lines.push('Text me what you end up having so I can log it.');
  return lines.join('\n');
}

function today(ctx: BrainInput, entries: DiaryEntry[]): string {
  const date = localDate(ctx.now, ctx.tz);
  const day = entries.filter((e) => e.date === date).sort((a, b) => a.ts.localeCompare(b.ts));
  if (!day.length) return 'Nothing logged yet today. Text me your first meal, e.g. “porridge with apple”.';
  const t = (e: DiaryEntry) => clock(new Date(e.ts), ctx.tz);
  const ms = meals(day).map((m) => `${m.data?.name ?? 'Meal'} (${t(m)})`);
  const ss = symptoms(day).map((s) => `${String(s.data?.label ?? 'symptom').toLowerCase()} ${s.value ?? s.data?.severity} out of 10 (${t(s)})`);
  const lines = [`📅 Today so far`, bucketLine(bucketFor(entries, date))];
  lines.push(`🍽 ${ms.length ? ms.join(', ') : 'no meals yet'}`);
  lines.push(`🩺 ${ss.length ? ss.join(', ') : 'no symptoms 🙌'}`);
  const bad = risky(meals(day).flatMap(ingredientsOf));
  if (bad.length) lines.push(`Biggest histamine load: ${list(bad.slice(0, 3).map((b) => say(b.word)))}.`);
  return lines.join('\n');
}

/** The full analysis (fair blame, recent vs six months, change points) once there's enough to go on. */
function deepReport(entries: DiaryEntry[], todayDate: string): string | null {
  const a = analyze(entries, { today: todayDate, priors: tablePriors() });
  if (a.meals < 20 || a.flares < 3 || !a.headline.length) return null;
  const days = new Set(entries.map((e) => e.date)).size;
  return [`📊 Your patterns (${days} days logged: ${a.meals} meals, ${a.flares} flares)`, ...a.headline,
    'Recent weeks count more than old ones, and blame is shared between foods eaten together. Patterns, not proof: try leaving one out for 2 weeks.'].join('\n');
}

/** What the full analysis says about one food, when it has something to add. */
function deepLine(food: string, entries: DiaryEntry[], todayDate: string): { line: string; trigger: boolean } | null {
  const ids = canonical(food);
  if (!ids.length || meals(entries).length < 20) return null;
  const r = analyze(entries, { today: todayDate, priors: tablePriors() }).foods.find((f) => f.members.some((m) => ids.includes(m)));
  if (!r || r.status === 'unsure') return null;
  const icon = { new: '🆕', active: '🔴', threshold: '⚖️', fading: '🟡', safe: '🟢', unsure: '' }[r.status];
  return { line: `${icon} Your diary: ${r.summary}`, trigger: r.status === 'new' || r.status === 'active' };
}

function triggerReport(entries: DiaryEntry[], todayDate?: string): string {
  const deep = todayDate ? deepReport(entries, todayDate) : null;
  if (deep) return deep;
  const { stats, flareCount, mealCount } = triggerStats(entries);
  if (mealCount < 4 || flareCount < 1) {
    return `I need a bit more to go on (${mealCount} meal${mealCount === 1 ? "" : "s"}, ${flareCount} flare${flareCount === 1 ? "" : "s"} so far). Keep texting meals and symptoms for 3–5 days and I’ll show which foods line up with your flares.`;
  }
  const sus = stats.filter((s) => s.eaten >= 2 && s.followed >= 2 && s.followed / s.eaten >= 0.5).sort((a, b) => b.followed / b.eaten - a.followed / a.eaten || b.followed - a.followed).slice(0, 3);
  const safe = stats.filter((s) => s.eaten >= 3 && s.followed === 0).sort((a, b) => b.eaten - a.eaten).slice(0, 3);
  const lines = [`📊 Your patterns (last 30 days: ${mealCount} meal${mealCount === 1 ? "" : "s"}, ${flareCount} flare${flareCount === 1 ? "" : "s"})`];
  if (sus.length) {
    lines.push('Foods that came before flares most often:');
    sus.forEach((s, i) => lines.push(`${i + 1}. ${s.food}: ${s.followed} of ${s.eaten} times`));
  } else {
    lines.push('No food stands out yet. That’s useful too: your flares may come from sleep, stress or how full the bucket was.');
  }
  if (safe.length) lines.push(`🟢 No flares after these so far: ${list(safe.map((s) => s.food))}.`);
  lines.push('These are patterns, not proof. If you’d like to test one, talk to your doctor or dietitian about leaving it out for a while.');
  return lines.join('\n');
}

const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

// ---------- entry point ----------

/** Reply to a "REVIEW" on its own: wait a little for the review as a plain message. */
export const REVIEW_WAIT = '⭐ Thank you! Just reply with what you think: a score from 1 to 5 if you like, then a few words, e.g. “4 love the replies, wish it had recipes”. Add “ok to share” if we can quote you (never your name or number).';
export const REVIEW_NUDGE = '💬 Quick favour: how is HistaLog working for you? Reply REVIEW and a few words, e.g. “REVIEW 5 so easy, wish it had recipes”. We read every one.';
const COMMAND = /^(start|join|begin|resume|stop|pause|cancel|end|quit|delete|erase|help|menu|undo|link|remind|review|feedback|rate|bucket|report|forget)\b/;

/** Reviews made easy by text: a bare REVIEW waits for a plain reply, and after a few logs we ask once. */
export async function think(ctx: BrainInput): Promise<BrainResult> {
  const t = ctx.texter;
  const text = ctx.text.trim().slice(0, 1000);
  const word = text.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
  const now = ctx.now.toISOString();
  if (t?.consentAt && !t.stoppedAt) {
    // "REVIEW" on its own → "just reply with what you think".
    if (/^(review|feedback|rate|rating)$/.test(word)) {
      return { reply: REVIEW_WAIT, intent: 'review_ask', telemetry: null, effects: [{ type: 'texter', patch: { reviewWaitUntil: new Date(ctx.now.getTime() + 30 * 60000).toISOString() } }] };
    }
    // The reply to that.
    if (t.reviewWaitUntil && t.reviewWaitUntil > now && !COMMAND.test(word) && text.length >= 3) {
      const r = splitRating(text);
      if (r.body.length >= 3) {
        return {
          reply: reviewThanks(r), intent: 'review', telemetry: null,
          effects: [{ type: 'review', rating: r.rating, body: r.body, show: /ok to (share|quote)|you can (share|quote)/i.test(r.body) }, { type: 'texter', patch: { reviewWaitUntil: null } }],
        };
      }
    }
  }
  const res = await thinkCore(ctx);
  // Once, after someone has logged a few things: ask how it's going.
  if (t?.consentAt && !t.stoppedAt && !t.reviewAskedAt && ctx.entries.length >= 4 && res.effects.some((e) => e.type === 'put')) {
    res.reply = `${res.reply}\n\n${REVIEW_NUDGE}`;
    res.effects.push({ type: 'texter', patch: { reviewAskedAt: now } });
  }
  return res;
}

async function thinkCore(ctx: BrainInput): Promise<BrainResult> {
  const text = ctx.text.trim().slice(0, 1000);
  const word = text.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
  const effects: Effect[] = [];
  const done = (reply: string, intent: string, telemetry: NebiusTelemetry | null = null): BrainResult => ({ reply, intent, effects, telemetry });
  const t = ctx.texter;
  const consented = !!t?.consentAt && !t.stoppedAt;

  const rev = readReviewText(text);
  if (rev) {
    if (rev.body.length < 3) return done(REVIEW_ASK, 'review_ask');
    effects.push({ type: 'review', rating: rev.rating, body: rev.body, show: /ok to (share|quote)|you can (share|quote)/i.test(rev.body) });
    return done(reviewThanks(rev), 'review');
  }
  if (/^(start|join|begin|resume|unstop)$/.test(word)) {
    effects.push({ type: 'texter', patch: { consentAt: t?.consentAt ?? ctx.now.toISOString(), stoppedAt: null } });
    if (t?.consentAt && !t.stoppedAt) return done(`You’re all set 🙌 What have you eaten today?\n\n${HELP.split('\n').slice(2, 6).join('\n')}`, 'start');
    return done(`${HELP}\n\nWhat did you have for your last meal?`, 'start');
  }
  if (/^(stop|stopall|unsubscribe|pause|cancel|end|quit)$/.test(word)) {
    effects.push({ type: 'texter', patch: { stoppedAt: ctx.now.toISOString() } });
    return done('Paused. I won’t message you or save anything. Your diary is kept. Text START to carry on, or DELETE to erase it.', 'stop');
  }
  if (/^(delete|erase|delete everything|delete my (data|account|diary|info|information)|delete account|delete me|erase me|remove me|remove my (data|account)|forget me)[.!]*$/.test(word)) {
    effects.push({ type: 'erase' });
    return done(t?.linked
      ? 'Done. I’ve forgotten your number, your reviews and your usage history. Logs already synced to your HistaLog app stay there; delete them in the app if you want. Text START to begin again.'
      : 'Done. Your diary, your number, your reviews and your usage history are erased. Text START if you ever want to begin again.', 'delete');
  }
  // LINK + code from the app's "Connect iMessage" card. Checked before consent: sending a code made in
  // the app is a clear yes, so a first-time texter is signed up and linked in one go.
  const link = text.match(/^link\s*:?\s*([a-z0-9 -]{6,12})$/i);
  if (link) {
    const code = link[1].toUpperCase().replace(/[^A-Z0-9]/g, '');
    const id = ctx.linkDiary ? await ctx.linkDiary(code) : null;
    if (!id) return done('That code didn’t work. In the HistaLog app open You → Connect iMessage for a fresh one (codes last 7 days and work once).', 'link_failed');
    if (!consented) effects.push({ type: 'texter', patch: { consentAt: t?.consentAt ?? ctx.now.toISOString(), stoppedAt: null } });
    effects.push({ type: 'link', diaryId: id });
    const moved = consented && ctx.entries.length ? `, and your ${ctx.entries.length} earlier logs are moving over too` : '';
    return done(`🔗 Connected! Everything you text now lands in your HistaLog diary, the same one as the app${moved}.\n\nText me what you eat and how you feel, e.g. “oats and blueberries for breakfast” or “itchy skin, about a 6”. STOP pauses, DELETE forgets your number.`, 'link');
  }
  if (!consented) {
    if (t?.stoppedAt) return done('You’re paused, so I haven’t saved that. Text START to carry on.', 'paused');
    return done(`${HELP}\n\n${CONSENT}`, 'intro');
  }
  if (/^(help|\?|menu|commands|info)$/.test(word)) return done(withVote(HELP, ctx.now), 'help');
  if (/^(?:what(?:'s| is| does)?|whats|explain)?\s*(?:the |my |a |this )?(?:histamine )?bucket(?: mean| means)?\??$/.test(word)) return done(BUCKET_WHAT, 'bucket_what');
  const remind = word.match(/^(?:remind(?:er|ers)?|check ?ins?|nudge)(?: me)?(?: (on|off|stop|yes|no))?(?: (?:at|around) (\d{1,2})(?: ?(am|pm))?)?$/);
  if (remind) {
    if (remind[1] === 'off' || remind[1] === 'stop' || remind[1] === 'no') {
      effects.push({ type: 'texter', patch: { remindHour: null } });
      return done('Check-ins off. I’ll only reply when you text me. REMIND ON brings them back.', 'remind_off');
    }
    let h = remind[2] ? Number(remind[2]) : 20;
    if (remind[3] === 'pm' && h < 12) h += 12;
    if (remind[3] === 'am' && h === 12) h = 0;
    if (!remind[3] && remind[2] && h >= 1 && h <= 11) h += 12; // "remind me at 8" means the evening
    if (h > 23) return done('Pick an hour like “remind me at 8pm”.', 'remind');
    effects.push({ type: 'texter', patch: { remindHour: h } });
    const at = `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;
    return done(`🌙 Done. Around ${at} each day I’ll ask what you ate or felt, if you haven’t told me yet. On Sundays you’ll get your week in one message. Change it with “remind me at 9pm”, or text REMIND OFF.`, 'remind_on');
  }

  const entries = [...ctx.entries];
  if (/^(undo|oops|delete last|remove last)$/.test(word)) {
    const last = [...entries].filter((e) => e.data?.via === 'text').sort((a, b) => b.ts.localeCompare(a.ts) || 0)[0];
    if (!last) return done('Nothing from texts to undo.', 'undo');
    effects.push({ type: 'delete', uid: last.uid });
    return done(`↩️ Removed: ${last.data?.name ?? last.data?.label ?? last.kind}${last.kind === 'symptom' ? ` ${last.value} out of 10` : ''}.`, 'undo');
  }
  // A bare number right after a symptom changes its severity.
  const num = word.match(/^(10|[1-9])(?: ?10)?$/);
  if (num) {
    const lastSym = symptoms(entries).sort((a, b) => b.ts.localeCompare(a.ts))[0];
    if (lastSym && ctx.now.getTime() - Date.parse(lastSym.ts) < 3 * 3600000) {
      const v = Number(num[1]);
      const { uid, ...rest } = lastSym;
      effects.push({ type: 'put', uid, entry: { ...rest, value: v, data: { ...rest.data, severity: v, guessed: undefined } } });
      return done(`Updated: ${String(lastSym.data?.label ?? 'symptom').toLowerCase()} is now ${v} out of 10.`, 'severity');
    }
  }
  if (/^(my )?(chart|charts|graph|timeline|report|food timeline)$/.test(word)) {
    const days = new Set(entries.map((e) => e.date)).size;
    if (!t?.diaryId || t.diaryId === 'demo') return done(`Here’s an example of what a few weeks of texts reveal: ${SITE}/api/report?demo=1\nText START to begin your own.`, 'chart');
    return done(`📈 Your food timeline (private, works for 7 days):\n${SITE}/api/report?t=${reportToken(t.diaryId, ctx.now.getTime())}${days < 21 ? `\nYou have ${days} day${days === 1 ? '' : 's'} logged; lines get clearer after about 3 weeks. Example of a full one: ${SITE}/api/report?demo=1` : ''}`, 'chart');
  }
  if (/^(thanks|thank you|thx|ty|cheers|ok|okay|cool|great|nice|👍)$/.test(word)) return done('Anytime 💛 Text me whenever you eat or feel something.', 'thanks');

  const { parsed, telemetry } = await (ctx.parser ?? parse)(text, { now: ctx.now, tz: ctx.tz });
  const out: string[] = [];
  const intents: string[] = [];
  if (EMERGENCY.test(text)) out.push(EMERGENCY_TEXT);
  if (parsed.avoid.length) {
    const next = Array.from(new Set([...(t?.triggers ?? []), ...parsed.avoid])).slice(0, 30);
    effects.push({ type: 'texter', patch: { triggers: next } });
    if (t) t.triggers = next;
    out.push(`Noted 🧠 I’ll flag it whenever ${list(parsed.avoid)} shows up in a meal or a question.`);
    intents.push('avoid');
  }
  if (parsed.meals.length) { out.push(logMeals(parsed.meals, ctx, entries, effects)); intents.push('meal'); }
  const justLogged = new Set(effects.filter((e) => e.type === 'put').map((e) => e.uid));
  if (parsed.symptoms.length) { out.push(logSymptoms(parsed.symptoms, ctx, entries, effects, justLogged)); intents.push('symptom'); }
  const justLoggedAll = new Set(effects.filter((e) => e.type === 'put').map((e) => e.uid));
  let menu = parsed.menu ?? [];
  if (menu.length < 2 && !parsed.meals.length && !parsed.symptoms.length) {
    const names = menuList(text);
    if (names) menu = names.map((food) => parsed.ask.find((a) => a.food === food) ?? { food, ingredients: [] });
  }
  if (menu.length >= 2) { out.push(answerMenu(menu, ctx, entries)); intents.push('menu'); }
  else for (const a of parsed.ask) { out.push(answerAsk(a, ctx, entries)); intents.push('ask'); }
  if (parsed.today) { out.push(today(ctx, entries)); intents.push('today'); }
  if (parsed.triggers) { out.push(triggerReport(entries, localDate(ctx.now, ctx.tz))); intents.push('triggers'); }
  if (parsed.meals.length && !parsed.symptoms.length && !parsed.ask.length) out.push('If you notice a reaction in the next few hours (itching, flushing, a headache…), text me what it is and how bad from 1 to 10, e.g. “itchy 6”. Feel fine? No need to reply.');
  // New here: say what the bucket is the first few times it shows up.
  const before = entries.filter((e) => (e.kind === 'meal' || e.kind === 'symptom') && !justLoggedAll.has(e.uid)).length;
  if (before < 4 && out.some((o) => o.includes('🪣 Bucket'))) out.push(BUCKET_WHAT);
  // First logs from someone without check-ins: offer the evening nudge once or twice, so people come back.
  if (t && t.remindHour == null && before < 2 && justLoggedAll.size) out.push('🌙 Want a gentle nudge each evening, only if you haven’t logged yet? Reply REMIND ON. REMIND OFF stops it any time.');
  if (!out.length && PERIOD.test(text)) { out.push(PERIOD_REPLY); intents.push('cycle'); }
  if (!out.length && parsed.chat) { out.push(safeChat(parsed.chat)); intents.push('chat'); }
  if (!out.length) {
    out.push('I didn’t catch a meal or a symptom there. Try “chicken and rice for dinner”, “headache 4” or “can I have mango?”. Text HELP for more.');
    intents.push('unknown');
  }
  return done(out.join('\n\n'), intents.join('+'), telemetry);
}

const PERIOD = /\b(period|menstrua\w*|my cycle|time of the month|pms)\b/i;
const PERIOD_REPLY = 'Thanks for telling me 🌸 Some people notice more histamine symptoms around their period, as hormone levels change. I can’t track cycles by text yet, but the HistaLog app has a period tracker on Today that checks whether your flares follow your cycle. Keep texting me meals and symptoms as usual.';

/** Foods the model must not recommend: the table rates each as high, a liberator or a DAO blocker. */
const RISKY_IDEA = /\b(lemons?|lime|limes|oranges?|grapefruit|citrus|vinegar|tomato(?:es)?|spinach|aubergine|eggplant|avocados?|mushrooms?|parmesan|cheddar|aged cheese|blue cheese|yogh?urt|salami|bacon|ham|chorizo|smoked \w+|cured \w+|sauerkraut|kimchi|miso|kombucha|soy sauce|wine|beer|chocolate|cocoa|walnuts?|cashews?|peanuts?|strawberr(?:y|ies)|bananas?|pineapple|papaya|kiwi|leftovers?)\b/gi;

/** The model's free-text answer must never recommend a food the table rates as a trigger. */
export function safeChat(reply: string): string {
  const flagged = new Set<string>();
  for (const sentence of reply.split(/(?<=[.!?])\s+/)) {
    if (/\b(avoid|skip|limit|cut|not|no|never|instead of|without|high|trigger|liberator)\b/i.test(sentence)) continue;
    for (const m of sentence.matchAll(RISKY_IDEA)) flagged.add(m[0].toLowerCase());
  }
  if (!flagged.size) return reply;
  return `${reply}\n\n⚠️ Skip the ${[...flagged].slice(0, 3).join(', ')} if you’re sensitive: ${flagged.size > 1 ? 'they’re' : 'it’s'} often listed as a histamine trigger.`;
}

/** While People's Choice voting is open (until Wed 23 Dec 2026, 23:59 UTC), HELP ends with one line asking for a vote. */
const VOTE_END = Date.parse('2026-12-24T00:00:00Z');
export function withVote(text: string, now: Date): string {
  if (now.getTime() >= VOTE_END) return text;
  return `${text}\n\n🏆 HistaLog is up for the Merry Shipmas People’s Choice award. If I’m helping you, a vote means a lot: https://app.merryshipmas.com/try/histalog-dc8491`;
}
