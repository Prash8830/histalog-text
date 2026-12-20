import { complete, type NebiusTelemetry } from './nebius.js';
import { splitIngredients } from './histamine.js';

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack' | 'drink';
export interface ParsedMeal { name: string; ingredients: string[]; minutesAgo: number; type: MealType | null; leftover: boolean }
export interface ParsedSymptom { label: string; severity: number | null; areas: string[]; minutesAgo: number }
export interface Parsed {
  meals: ParsedMeal[];
  symptoms: ParsedSymptom[];
  ask: { food: string; ingredients: string[] }[];
  /** Two or more dishes they are choosing between (a menu). */
  menu: { food: string; ingredients: string[] }[];
  today: boolean;
  triggers: boolean;
  avoid: string[];
  chat: string | null;
}

export const EMPTY: Parsed = { meals: [], symptoms: [], ask: [], menu: [], today: false, triggers: false, avoid: [], chat: null };

const SYSTEM = `You turn one text message from a person with histamine intolerance into JSON for their food & symptom diary.
Return ONLY a JSON object with exactly these keys:
{"meals":[{"name":"short dish name","ingredients":["plain ingredient words"],"minutes_ago":0,"type":"breakfast|lunch|dinner|snack|drink|null","leftover":false}],
 "symptoms":[{"label":"Itching|Hives|Flushing|Headache|Migraine|Stomach pain|Bloating|Nausea|Diarrhoea|Blocked nose|Sneezing|Fatigue|Brain fog|Palpitations|Anxiety|Swelling|other short label","severity":1-10 or null,"areas":["skin","face"...],"minutes_ago":0}],
 "ask":[{"food":"food or dish they ask whether they can eat/drink","ingredients":["its usual main ingredients, same style as meals"]}],
 "menu":[{"food":"dish name as written","ingredients":["its usual main ingredients, same style as meals"]}],
 "today":false,
 "triggers":false,
 "avoid":["food the person says they react to or are allergic to"],
 "chat":null}
Rules:
- meals = things they say they ate or drank (past or now). Split separate dishes. For a dish, list its usual main ingredients in plain words (e.g. pizza -> tomato, aged cheese, bread; pad thai -> rice noodles, egg, prawn, peanut, fish sauce, lime, tamarind). Say "aged cheese" for cheddar/parmesan-type cheese, keep fresh cheeses by name (mozzarella, paneer). Keep words the person used (e.g. "leftover").
- type: a drink on its own (wine, beer, coffee, tea, juice, a smoothie) is "drink", whatever the time.
- minutes_ago: minutes between the current time and when it happened, from "an hour ago", "at 8", "at lunch", "last night" etc. Default 0. Never negative.
- severity: map words: slightly/a bit/a little/mild=3, moderate/quite=5, bad=7, really bad/awful=8, worst=10; a number like "6" or "6/10" is the severity; null if no hint. Never default to 5.
- ask: questions like "can I have X", "is X ok", "X safe?", "what about X". Not meals.
- menu: when they list 2 or more dishes to choose between (a pasted menu, "which should I order", "X or Y?", "options: ..."), put EACH dish in menu (up to 12) and leave meals and ask empty.
- today=true for "how's today", "summary", "how am I doing". triggers=true for "my triggers", "what's causing this", "weekly report", "what should I avoid".
- If a symptom names a food or drink it came after ("headache after wine", "itchy since the curry"), also put that food in meals with the same minutes_ago.
- chat: ONLY if the message is a general question or chit-chat that none of the above covers, write a warm, accurate reply under 280 characters about histamine intolerance in plain words. Never diagnose; for severe reactions say to seek urgent care. Otherwise null.
- In chat, any food or meal idea must use only fresh, low-histamine foods: freshly cooked meat, chicken or fish, eggs, rice, oats, quinoa, potato, sweet potato, courgette, carrot, broccoli, green beans, cucumber, apple, pear, blueberries, fresh herbs, olive oil, salt. NEVER suggest lemon, lime or other citrus, vinegar, tomato, spinach, aubergine, avocado, mushrooms, aged cheese, yogurt, cured or smoked meat or fish, anything fermented, wine or beer, chocolate, nuts, strawberries, banana, pineapple, soy sauce or leftovers.
- Use empty arrays when nothing applies. Never invent meals or symptoms that are not in the message.`;

const MEAL_TYPES = new Set(['breakfast', 'lunch', 'dinner', 'snack', 'drink']);
const clampMin = (n: unknown) => (typeof n === 'number' && isFinite(n) ? Math.min(48 * 60, Math.max(0, Math.round(n))) : 0);
const strs = (a: unknown, max = 12) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string' && x.trim()).map((x: string) => x.trim().toLowerCase().slice(0, 60)).slice(0, max) : []);

export function normalise(raw: any): Parsed {
  const o = raw && typeof raw === 'object' ? raw : {};
  return {
    meals: (Array.isArray(o.meals) ? o.meals : []).slice(0, 5).map((m: any) => ({
      name: String(m?.name ?? '').trim().slice(0, 60) || 'Meal',
      ingredients: strs(m?.ingredients),
      minutesAgo: clampMin(m?.minutes_ago),
      type: MEAL_TYPES.has(m?.type) ? m.type : null,
      leftover: !!m?.leftover,
    })).filter((m: ParsedMeal) => m.name !== 'Meal' || m.ingredients.length),
    symptoms: (Array.isArray(o.symptoms) ? o.symptoms : []).slice(0, 5).map((s: any) => ({
      label: cap(String(s?.label ?? 'Symptom').trim().slice(0, 40)),
      severity: typeof s?.severity === 'number' && s.severity >= 1 ? Math.min(10, Math.round(s.severity)) : null,
      areas: strs(s?.areas, 5),
      minutesAgo: clampMin(s?.minutes_ago),
    })),
    ask: (Array.isArray(o.ask) ? o.ask : []).slice(0, 4).map((a: any) =>
      typeof a === 'string' ? { food: a.trim().toLowerCase(), ingredients: [] } : { food: String(a?.food ?? '').trim().toLowerCase().slice(0, 60), ingredients: strs(a?.ingredients) },
    ).filter((a: { food: string }) => a.food),
    menu: (Array.isArray(o.menu) ? o.menu : []).slice(0, 12).map((a: any) =>
      typeof a === 'string' ? { food: a.trim().toLowerCase().slice(0, 60), ingredients: [] } : { food: String(a?.food ?? '').trim().toLowerCase().slice(0, 60), ingredients: strs(a?.ingredients) },
    ).filter((a: { food: string }) => a.food),
    today: !!o.today,
    triggers: !!o.triggers,
    avoid: strs(o.avoid, 5),
    chat: typeof o.chat === 'string' && o.chat.trim() ? o.chat.trim().slice(0, 400) : null,
  };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Ask the model; on any failure fall back to simple pattern rules so a text is never dropped. */
export async function parse(text: string, when?: { now: Date; tz: string }): Promise<{ parsed: Parsed; telemetry: NebiusTelemetry | null }> {
  const now = when ? new Intl.DateTimeFormat('en-GB', { timeZone: when.tz, weekday: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(when.now) : null;
  try {
    const r = await complete([
      { role: 'system', content: SYSTEM },
      { role: 'user', content: `${now ? `(It is now ${now} where they are. Use this for minutes_ago, e.g. "at 8" for breakfast; "woke up with" means around 7am today.)\n` : ''}Message: ${text}` },
    ], { maxTokens: 900 });
    // JSON mode is unreliable on some models, so ask in the prompt and cut out the object.
    const json = r.text.slice(r.text.indexOf('{'), r.text.lastIndexOf('}') + 1);
    return { parsed: normalise(JSON.parse(json)), telemetry: r.telemetry };
  } catch (e) {
    console.warn('parse fallback:', (e as Error).message);
    return { parsed: fallback(text), telemetry: null };
  }
}

const SYMPTOM_WORDS: [RegExp, string][] = [
  [/itch/i, 'Itching'], [/hive|rash|welt/i, 'Hives'], [/flush|red face|hot face/i, 'Flushing'], [/migraine/i, 'Migraine'],
  [/headache|head ache/i, 'Headache'], [/bloat/i, 'Bloating'], [/nause|sick/i, 'Nausea'], [/stomach|tummy|cramp/i, 'Stomach pain'],
  [/diarr/i, 'Diarrhoea'], [/blocked nose|stuffy|congest/i, 'Blocked nose'], [/sneez/i, 'Sneezing'], [/tired|fatigue|exhaust/i, 'Fatigue'],
  [/brain fog|foggy/i, 'Brain fog'], [/palpitat|heart racing/i, 'Palpitations'], [/anxi/i, 'Anxiety'], [/swell/i, 'Swelling'],
];

/**
 * Severity from plain words when no number was given ("slightly red" → 3). The words win over the
 * model's guess, which tends to fall back to the middle. Returns the word too, to say why.
 */
export function severityWords(text: string): { n: number; word: string } | null {
  const t = text.toLowerCase();
  if (/\b(10|[1-9])\s*(?:\/\s*10|out of 10)?\b/.test(t) && !/\b\d{1,2}\s*(?:min|mins|minutes|h|hr|hrs|hours|am|pm)\b/.test(t)) return null; // a number says it better
  const rules: [RegExp, number][] = [
    [/\b(worst ever|worst|unbearable|excruciating)\b/, 9],
    [/\b(really bad|very bad|so bad|awful|terrible|horrible|severe|extreme(?:ly)?)\b/, 8],
    [/\b(slight(?:ly)?|mild(?:ly)?|a (?:little|bit|touch)|bit of|faint(?:ly)?|barely|tiny|a tad)\b/, 3],
    [/\b(moderate(?:ly)?|quite|fairly|pretty|medium)\b/, 5],
    [/\b(bad|strong(?:ly)?|intense)\b/, 7],
  ];
  for (const [re, n] of rules) { const m = t.match(re); if (m) return { n, word: m[1] }; }
  return null;
}

/** Pattern rules used only when the model is unreachable. */
export function fallback(text: string): Parsed {
  const t = text.trim();
  const p: Parsed = { ...EMPTY, meals: [], symptoms: [], ask: [], menu: [], avoid: [] };
  const menu = menuList(t);
  if (menu) return { ...p, menu: menu.map((food) => ({ food, ingredients: [] })) };
  const ask = t.match(/^(?:can|could|may|should)\s+i\s+(?:have|eat|drink|try)\s+(?:some\s+|a\s+|an\s+)?(.+?)\??$/i) || t.match(/^(?:is|are)\s+(.+?)\s+(?:ok|okay|safe|fine|high|low).*$/i);
  if (ask) return { ...p, ask: [{ food: ask[1].toLowerCase(), ingredients: [] }] };
  if (/how'?s today|how is today|summary|how am i/i.test(t)) return { ...p, today: true };
  if (/trigger|what should i avoid|report|what'?s causing/i.test(t)) return { ...p, triggers: true };
  const sev = t.match(/\b(10|[1-9])\s*(?:\/\s*10)?\b/);
  for (const [re, label] of SYMPTOM_WORDS) {
    if (re.test(t)) p.symptoms.push({ label, severity: sev ? Number(sev[1]) : severityWords(t)?.n ?? null, areas: [], minutesAgo: 0 });
  }
  const meal = t.match(/(?:^|\b)(?:had|ate|eaten|eating|drank|drinking|having)\s+(?:some\s+|a\s+|an\s+)?(.+?)(?:\s+for\s+(breakfast|lunch|dinner|snack))?[.!]?$/i);
  if (meal) {
    const name = meal[1].replace(/\b(and now|now|and i'?m|i'?m)\b.*$/i, '').trim();
    p.meals.push({ name, ingredients: splitIngredients(name), minutesAgo: 0, type: (meal[2]?.toLowerCase() as MealType) ?? null, leftover: /leftover/i.test(t) });
  }
  return p;
}

/** "menu: a, b, c", "which should I order: a or b", or a pasted list of 3+ lines → dish names. */
export function menuList(text: string): string[] | null {
  const t = text.trim();
  const head = t.match(/^(?:menu|options|choices|which (?:one )?(?:should|would|can) i (?:order|have|get|pick|choose)|what should i order|which is (?:best|safest|gentlest))\b[^\n:]*[:?\n-]?\s*/i);
  const lines = t.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  if (!head && lines.length < 3) return null;
  const body = head ? t.slice(head[0].length) : t;
  // A pasted menu has one dish per line (commas belong to the dish); a one-line list uses commas and "or".
  const dishes = body
    .split(body.includes('\n') ? /\n|•|·|\|/ : /,|;|\bor\b|•|·|\|/i)
    .map((d) => d.replace(/^[-*\d.)\s]+/, '').replace(/[£€$]\s?\d+([.,]\d+)?|\d+([.,]\d+)?\s?[£€$]|\?+$/g, '').trim().toLowerCase())
    .filter((d) => d.length >= 3 && d.length <= 60);
  return dishes.length >= 2 ? Array.from(new Set(dishes)).slice(0, 12) : null;
}
