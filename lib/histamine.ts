/**
 * In-house histamine reference table (v1). Built from commonly reported categories in public
 * literature (high-histamine / fermented / aged foods, histamine liberators, DAO blockers);
 * deliberately conservative and not a proprietary list. Individual tolerance varies a lot.
 *
 * Matching order: fresh foods that only *look* risky (paneer, mozzarella, herbal tea) → everyday
 * dishes, scored by their riskiest ingredient (pizza = tomato + aged cheese) → single foods.
 */
export type HistamineClass = 'high' | 'liberator' | 'dao_blocker' | 'medium' | 'low';

const TABLE: Record<Exclude<HistamineClass, 'low'>, string[]> = {
  high: [
    // aged / fermented dairy
    'aged cheese', 'parmesan', 'cheddar', 'blue cheese', 'gouda', 'brie', 'camembert', 'emmental', 'gruyere', 'feta', 'halloumi', 'manchego', 'pecorino', 'cheese',
    'yogurt', 'yoghurt', 'curd', 'dahi', 'kefir', 'buttermilk', 'lassi', 'chaas', 'sour cream', 'creme fraiche',
    // cured / processed / old meat and fish
    'salami', 'pepperoni', 'chorizo', 'prosciutto', 'pastrami', 'ham', 'bacon', 'sausage', 'hot dog', 'corned beef', 'jerky', 'smoked', 'cured', 'deli meat', 'pate',
    'canned fish', 'tinned fish', 'tuna', 'mackerel', 'sardine', 'anchovy', 'herring', 'fish sauce', 'shrimp paste', 'dried fish',
    // fermented plant foods
    'sauerkraut', 'kimchi', 'pickle', 'achar', 'olive', 'soy sauce', 'tamari', 'miso', 'tempeh', 'natto', 'kombucha', 'sourdough', 'idli', 'dosa', 'appam', 'dhokla', 'vinegar', 'ketchup', 'mustard', 'yeast extract', 'marmite', 'vegemite',
    // vegetables high in histamine
    'spinach', 'tomato', 'aubergine', 'eggplant', 'brinjal', 'baingan', 'avocado',
    // drinks
    'wine', 'beer', 'champagne', 'prosecco', 'cider', 'sake',
    // old food
    'leftover', 'reheated', 'yesterday',
  ],
  liberator: [
    'chocolate', 'cocoa', 'cacao', 'nutella', 'strawberr', 'raspberr', 'citrus', 'orange', 'lemon', 'lime', 'grapefruit', 'mandarin', 'clementine', 'tangerine',
    'banana', 'pineapple', 'papaya', 'kiwi', 'plum', 'mango',
    'walnut', 'cashew', 'peanut', 'pecan',
    'shellfish', 'shrimp', 'prawn', 'crab', 'lobster', 'mussel', 'oyster', 'clam', 'squid',
    'egg white', 'chilli', 'chili', 'spicy', 'hot sauce', 'sriracha', 'curry powder', 'garam masala', 'paprika', 'cinnamon', 'clove', 'nutmeg', 'additive', 'msg',
  ],
  dao_blocker: [
    'alcohol', 'vodka', 'whisky', 'whiskey', 'gin', 'rum', 'tequila', 'brandy', 'liqueur', 'cocktail',
    'black tea', 'green tea', 'tea', 'chai', 'matcha', 'mate', 'energy drink', 'red bull', 'monster',
  ],
  medium: [
    'coffee', 'espresso', 'latte', 'cappuccino', 'americano', 'flat white', 'mocha', 'cola',
    'pork', 'fish', 'salmon', 'cod', 'tofu', 'soy', 'soya', 'mushroom', 'wheat germ',
    'legume', 'chickpea', 'chana', 'chole', 'lentil', 'dal', 'daal', 'dhal', 'rajma', 'bean', 'pea', 'peas', 'edamame',
    'almond', 'hazelnut', 'pistachio', 'sunflower seed', 'pumpkin seed',
    'bread', 'naan', 'pizza base', 'pastry', 'croissant', 'cake', 'biscuit', 'cookie',
    'pumpkin', 'cherry', 'grape', 'raisin', 'date', 'dried fruit', 'fig',
    'garlic', 'onion', 'ginger',
  ],
};

/** Fresh foods that would otherwise match a riskier word ("cottage cheese" isn't aged cheese). */
const LOW_FIRST = [
  'cottage cheese', 'cream cheese', 'mozzarella', 'burrata', 'ricotta', 'mascarpone', 'paneer', 'fresh cheese', 'quark',
  'herbal tea', 'peppermint tea', 'chamomile tea', 'chamomile', 'rooibos tea', 'rooibos', 'ginger tea', 'fennel tea', 'decaf',
  'olive oil', 'mustard oil', 'fresh fish', 'fresh chicken', 'egg yolk', 'coconut', 'butter', 'ghee', 'rice', 'oat', 'quinoa', 'potato',
  'sweet potato', 'courgette', 'zucchini', 'cucumber', 'carrot', 'broccoli', 'cauliflower', 'lettuce', 'apple', 'pear', 'blueberr', 'melon', 'watermelon',
];

/** Everyday dishes → their main ingredients. A dish counts as its riskiest ingredient. */
const DISHES: Record<string, string[]> = {
  pizza: ['tomato', 'cheese', 'bread'],
  lasagne: ['tomato', 'cheese'], lasagna: ['tomato', 'cheese'],
  bolognese: ['tomato'], marinara: ['tomato'], arrabbiata: ['tomato', 'chilli'], 'pasta sauce': ['tomato'],
  carbonara: ['bacon', 'parmesan'], pesto: ['parmesan'], 'mac and cheese': ['cheese'], 'macaroni cheese': ['cheese'],
  burger: ['bread', 'cheese', 'ketchup'], cheeseburger: ['cheese', 'ketchup'], sandwich: ['bread'], toastie: ['cheese', 'bread'],
  'fish and chips': ['fish', 'vinegar'], 'full english': ['sausage', 'bacon', 'tomato', 'bean'], 'baked beans': ['tomato', 'bean'],
  'shepherd': ['tomato'], 'cottage pie': ['tomato'], 'chilli con carne': ['tomato', 'chilli', 'bean'],
  ramen: ['soy sauce', 'miso'], sushi: ['fish', 'soy sauce', 'vinegar'], 'stir fry': ['soy sauce'], teriyaki: ['soy sauce'],
  curry: ['tomato', 'curry powder'], 'tikka masala': ['tomato', 'curry powder', 'yogurt'], 'butter chicken': ['tomato', 'curry powder'],
  korma: ['yogurt', 'cashew'], biryani: ['yogurt', 'garam masala'], 'pav bhaji': ['tomato', 'bread'], 'chole bhature': ['chickpea', 'tomato'],
  'rajma chawal': ['rajma', 'tomato'], 'palak paneer': ['spinach'], palak: ['spinach'], sambar: ['dal', 'tomato'], rasam: ['tomato', 'tamarind'],
  raita: ['yogurt'], kadhi: ['yogurt'], uttapam: ['dosa'], pakora: ['chickpea'], bhaji: ['chickpea'], samosa: ['pea', 'pastry'],
  khichdi: ['rice', 'dal'], khichri: ['rice', 'dal'], chole: ['chickpea', 'tomato'], 'chana masala': ['chickpea', 'tomato'], 'paneer bhurji': ['paneer'],
  shakshuka: ['tomato'], ketchup: ['tomato', 'vinegar'], salsa: ['tomato', 'chilli'], guacamole: ['avocado', 'lime'],
  'caesar salad': ['parmesan', 'anchovy'], 'greek salad': ['feta', 'tomato', 'olive'],
  smoothie: ['banana', 'strawberr'], 'hot chocolate': ['chocolate'], brownie: ['chocolate'], tiramisu: ['coffee', 'cocoa'],
};

const POINTS: Record<HistamineClass, number> = {
  high: 3,
  liberator: 2,
  dao_blocker: 2,
  medium: 1,
  low: 0,
};

export const CLASS_LABEL: Record<HistamineClass, string> = {
  high: 'High histamine',
  liberator: 'Histamine liberator',
  dao_blocker: 'DAO blocker',
  medium: 'Moderate',
  low: 'Low / unknown',
};

const esc = (k: string) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Short words must match whole ("pea" is not "pear", "gin" is not "ginger"); longer ones may start a word ("pickle" → "pickled"). */
const re = (k: string) =>
  new RegExp(k.length <= 4 ? `\\b${esc(k)}(s|es)?\\b` : k.endsWith('y') ? `\\b${esc(k.slice(0, -1))}(y|ies)` : `\\b${esc(k)}`, 'i');
const ORDER = ['high', 'liberator', 'dao_blocker', 'medium'] as const;
const MATCHERS = Object.fromEntries(ORDER.map((cls) => [cls, TABLE[cls].map((k) => [k, re(k)] as const)])) as Record<
  (typeof ORDER)[number],
  (readonly [string, RegExp])[]
>;
const LOW_RE = LOW_FIRST.map(re);
const DISH_RE = Object.entries(DISHES).map(([k, parts]) => [re(k), parts] as const);

function single(s: string): { cls: HistamineClass; word?: string } {
  for (const cls of ORDER) {
    const hit = MATCHERS[cls].find(([, r]) => r.test(s));
    if (hit) return { cls, word: hit[0] };
  }
  return { cls: 'low' };
}

/** The class of a food or dish, and which ingredient(s) decided it. */
export function explain(ingredient: string): { cls: HistamineClass; because: string[]; known: boolean } {
  const s = ingredient.toLowerCase().trim();
  const dish = DISH_RE.find(([r]) => r.test(s));
  if (dish) {
    const parts = dish[1].map((p) => ({ p, ...single(p) }));
    const worst = parts.reduce((a, b) => (POINTS[b.cls] > POINTS[a.cls] ? b : a));
    return { cls: worst.cls, because: parts.filter((x) => x.cls !== 'low').map((x) => x.p), known: true };
  }
  if (/\bdecaf/.test(s)) return { cls: 'low', because: [], known: true };
  if (LOW_RE.some((r) => r.test(s))) {
    // "spinach and paneer" was split earlier; a single phrase that names a fresh food is low.
    const rest = single(s.replace(new RegExp(LOW_FIRST.map(esc).join('|'), 'ig'), ''));
    return rest.cls === 'low' ? { cls: 'low', because: [], known: true } : { cls: rest.cls, because: rest.word ? [rest.word] : [], known: true };
  }
  const one = single(s);
  return { cls: one.cls, because: one.word ? [one.word] : [], known: one.cls !== 'low' };
}

export function classify(ingredient: string): HistamineClass {
  return explain(ingredient).cls;
}

export function ingredientPoints(ingredient: string): number {
  return POINTS[classify(ingredient)];
}

/** Lower-case, trimmed, de-duplicated ingredient list from a free-text string. */
export function splitIngredients(text: string): string[] {
  return Array.from(
    new Set(
      text
        .split(/[,;\n]| and | with /i)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    ),
  );
}

/** Like explain(), but a word that is itself in the table ("curry powder") is not read as a dish ("curry"). */
export function explainIngredient(ingredient: string): { cls: HistamineClass; because: string[]; known: boolean } {
  const s = ingredient.toLowerCase().trim();
  for (const cls of ORDER) if (TABLE[cls].includes(s)) return { cls, because: [s], known: true };
  return explain(ingredient);
}
