import { classify } from '../histamine.js';
import { FOODS } from './foods.js';

const LIFT: Record<string, number> = { high: 2.0, liberator: 1.7, dao_blocker: 1.7, medium: 1.3, low: 1.0, unknown: 1.15 };

/** Starting belief per food from the current hand-written table. */
let cache: Record<string, number> | null = null;
export function tablePriors(): Record<string, number> {
  return { ...(cache ??= Object.fromEntries(FOODS.map((f) => [f.id, LIFT[classify(f.words[1] ?? f.words[0])] ?? 1.15]))) };
}

/** Starting belief from the research engine's knowledge/foods.json, falling back to the table where research is silent. */
export function researchPriors(knowledge: { foods: { id: string; class: string }[] }): Record<string, number> {
  const base = tablePriors();
  for (const f of knowledge.foods) if (f.class !== 'unknown') base[f.id] = LIFT[f.class] ?? base[f.id];
  return base;
}
