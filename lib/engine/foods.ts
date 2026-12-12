/**
 * One name per food. Diary words ("tomatoes", "cherry tomato", "passata") map to a canonical id,
 * so evidence for the same food isn't split, and research claims attach to the same ids.
 */
export interface FoodDef { id: string; name: string; group: string; words: string[] }

const F = (id: string, group: string, words: string[], name = id.replace(/_/g, ' ')): FoodDef => ({ id, name, group, words: [id.replace(/_/g, ' '), ...words] });

export const FOODS: FoodDef[] = [
  // vegetables & fruit
  F('tomato', 'veg', ['tomatoes', 'cherry tomato', 'passata', 'tomato sauce', 'tomato puree', 'ketchup', 'marinara', 'bolognese', 'salsa']),
  F('spinach', 'veg', ['palak']),
  F('aubergine', 'veg', ['eggplant', 'brinjal', 'baingan']),
  F('avocado', 'veg', ['avocados', 'guacamole']),
  F('mushroom', 'veg', ['mushrooms']),
  F('sauerkraut', 'fermented', ['kimchi', 'fermented cabbage']),
  F('pickles', 'fermented', ['pickle', 'pickled', 'gherkin', 'achar']),
  F('olives', 'fermented', ['olive']),
  F('citrus', 'fruit', ['orange', 'lemon', 'lime', 'grapefruit', 'mandarin', 'clementine', 'tangerine']),
  F('strawberry', 'fruit', ['strawberries']),
  F('raspberry', 'fruit', ['raspberries']),
  F('banana', 'fruit', ['bananas']),
  F('pineapple', 'fruit', []),
  F('papaya', 'fruit', []),
  F('kiwi', 'fruit', ['kiwi fruit']),
  F('plum', 'fruit', ['plums', 'prune', 'prunes']),
  F('dried_fruit', 'fruit', ['raisin', 'raisins', 'dates', 'dried apricot', 'sultana']),
  F('apple', 'fruit', ['apples']),
  F('pear', 'fruit', ['pears']),
  F('blueberry', 'fruit', ['blueberries']),
  F('melon', 'fruit', ['watermelon', 'cantaloupe']),
  F('mango', 'fruit', ['mangoes']),
  F('grape', 'fruit', ['grapes']),
  F('cherry', 'fruit', ['cherries']),
  F('courgette', 'veg', ['zucchini']),
  F('cucumber', 'veg', []),
  F('carrot', 'veg', ['carrots']),
  F('broccoli', 'veg', []),
  F('cauliflower', 'veg', []),
  F('lettuce', 'veg', ['salad leaves', 'rocket', 'arugula']),
  F('potato', 'veg', ['potatoes', 'chips', 'fries', 'mash']),
  F('sweet_potato', 'veg', ['sweet potatoes']),
  F('onion', 'veg', ['onions', 'shallot', 'spring onion']),
  F('garlic', 'veg', []),
  F('pepper', 'veg', ['bell pepper', 'capsicum', 'peppers']),
  F('pulses', 'legume', ['beans', 'bean', 'lentil', 'lentils', 'dal', 'daal', 'chickpea', 'chickpeas', 'hummus', 'rajma', 'chana', 'kidney beans', 'baked beans']),
  F('peas', 'legume', ['pea', 'green peas']),
  F('soy', 'legume', ['soya', 'tofu', 'edamame', 'soy milk', 'soya milk']),
  F('soy_sauce', 'fermented', ['tamari', 'shoyu']),
  F('miso', 'fermented', []),
  F('tempeh', 'fermented', ['natto']),
  // dairy & eggs
  F('aged_cheese', 'dairy', ['cheddar', 'parmesan', 'parmigiano', 'gouda', 'brie', 'camembert', 'emmental', 'gruyere', 'blue cheese', 'stilton', 'roquefort', 'manchego', 'pecorino', 'feta', 'halloumi', 'cheese'], 'aged cheese'),
  F('fresh_cheese', 'dairy', ['mozzarella', 'burrata', 'ricotta', 'mascarpone', 'cream cheese', 'cottage cheese', 'paneer', 'quark'], 'fresh cheese'),
  F('yogurt', 'dairy', ['yoghurt', 'curd', 'dahi', 'kefir', 'lassi', 'raita', 'buttermilk', 'sour cream', 'creme fraiche']),
  F('milk', 'dairy', ['cream', 'butter', 'ghee']),
  F('egg', 'egg', ['eggs', 'omelette', 'scrambled eggs', 'boiled egg']),
  F('egg_white', 'egg', ['egg whites', 'meringue'], 'egg white'),
  // meat & fish
  F('cured_meat', 'meat', ['salami', 'pepperoni', 'chorizo', 'prosciutto', 'ham', 'bacon', 'pastrami', 'sausage', 'sausages', 'hot dog', 'jerky', 'deli meat', 'pate'], 'cured meat'),
  F('fresh_meat', 'meat', ['chicken', 'turkey', 'beef', 'lamb', 'pork', 'mince', 'ground beef', 'steak'], 'fresh meat'),
  F('tinned_fish', 'fish', ['tuna', 'canned fish', 'tinned fish', 'sardine', 'sardines', 'anchovy', 'anchovies', 'mackerel', 'herring', 'smoked salmon', 'smoked fish'], 'tinned or smoked fish'),
  F('fresh_fish', 'fish', ['salmon', 'cod', 'haddock', 'trout', 'sea bass', 'fish', 'white fish', 'sushi'], 'fresh fish'),
  F('shellfish', 'fish', ['prawn', 'prawns', 'shrimp', 'crab', 'lobster', 'mussel', 'mussels', 'oyster', 'oysters', 'clam', 'squid', 'calamari', 'scallop']),
  F('fish_sauce', 'fermented', ['shrimp paste']),
  // grains & nuts
  F('rice', 'grain', ['basmati', 'risotto']),
  F('oats', 'grain', ['oat', 'porridge', 'oatmeal', 'granola']),
  F('wheat', 'grain', ['bread', 'pasta', 'spaghetti', 'noodles', 'naan', 'toast', 'flour', 'couscous', 'wrap', 'tortilla', 'pizza base']),
  F('sourdough', 'fermented', ['sourdough bread']),
  F('yeast_extract', 'fermented', ['marmite', 'vegemite', 'yeast']),
  F('quinoa', 'grain', []),
  F('peanut', 'nut', ['peanuts', 'peanut butter']),
  F('walnut', 'nut', ['walnuts']),
  F('cashew', 'nut', ['cashews']),
  F('other_nuts', 'nut', ['almond', 'almonds', 'hazelnut', 'hazelnuts', 'pistachio', 'pecan'], 'other nuts'),
  F('seeds', 'nut', ['pumpkin seeds', 'sunflower seeds', 'chia', 'flax']),
  // drinks & extras
  F('wine', 'drink', ['red wine', 'white wine', 'prosecco', 'champagne', 'cava', 'rose']),
  F('beer', 'drink', ['lager', 'ale', 'cider']),
  F('spirits', 'drink', ['vodka', 'gin', 'rum', 'whisky', 'whiskey', 'tequila', 'cocktail', 'alcohol']),
  F('coffee', 'drink', ['espresso', 'latte', 'cappuccino', 'americano', 'flat white']),
  F('black_tea', 'drink', ['tea', 'chai', 'green tea', 'matcha', 'mate'], 'black or green tea'),
  F('herbal_tea', 'drink', ['chamomile', 'peppermint tea', 'rooibos', 'ginger tea'], 'herbal tea'),
  F('energy_drink', 'drink', ['red bull', 'monster']),
  F('kombucha', 'fermented', []),
  F('chocolate', 'sweet', ['cocoa', 'cacao', 'nutella', 'brownie', 'hot chocolate']),
  F('vinegar', 'fermented', ['balsamic', 'mustard']),
  F('chilli', 'spice', ['chili', 'chilli pepper', 'hot sauce', 'sriracha', 'paprika', 'cayenne']),
  F('spices', 'spice', ['curry powder', 'garam masala', 'cinnamon', 'clove', 'nutmeg', 'spice', 'spices']),
  F('leftovers', 'state', ['leftover', 'reheated', 'yesterday\'s']),
];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Longest words first, so "cream cheese" wins over "cream" and "cheese".
const INDEX = FOODS.flatMap((f) => f.words.map((w) => ({ w: w.toLowerCase(), id: f.id })))
  .sort((a, b) => b.w.length - a.w.length)
  .map(({ w, id }) => ({ id, re: new RegExp(`\\b${esc(w)}(?:e?s)?\\b`, 'i') }));

export const foodById = new Map(FOODS.map((f) => [f.id, f]));

/** Canonical ids found in a phrase ("leftover pizza with cherry tomatoes" → leftovers, tomato). Longest match wins, no double counting. */
export function canonical(phrase: string): string[] {
  let s = ` ${phrase.toLowerCase()} `;
  const out: string[] = [];
  for (const { id, re } of INDEX) {
    const m = s.match(re);
    if (m) {
      if (!out.includes(id)) out.push(id);
      s = s.replace(re, ' '.repeat(m[0].length));
    }
  }
  return out;
}

/** Canonical foods for a whole meal (its name plus ingredients). */
export function mealFoods(name: string, ingredients: string[]): string[] {
  const fromIngs = Array.from(new Set(ingredients.flatMap(canonical)));
  return fromIngs.length ? fromIngs : canonical(name);
}
