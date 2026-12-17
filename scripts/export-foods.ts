/**
 * Rebuilds public/foods.json from the app's food guide (app/src/lib/foodGuide.ts), so the website
 * and the app always show the same foods, other names and ratings.
 * Run from text-service/: npx tsx scripts/export-foods.ts
 */
import { mkdtempSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = join(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'foods-'));
copyFileSync(join(root, 'lib/histamine.ts'), join(dir, 'histamine.ts'));
writeFileSync(join(dir, 'foodGuide.ts'), readFileSync(join(root, '../app/src/lib/foodGuide.ts'), 'utf8'));
const g = await import(pathToFileURL(join(dir, 'foodGuide.ts')).href);

const out = {
  version: 2,
  cats: g.CATEGORIES.map((c: { key: string; label: string; emoji: string }) => ({ key: c.key, label: c.label, emoji: c.emoji })),
  why: g.WHY,
  levels: g.LEVEL_LABEL,
  evidence: g.EVIDENCE_LABEL,
  sources: g.SOURCES,
  foods: g.FOODS.map((f: { name: string; cat: string; level: string; cls: string; because: string[]; aka: string[]; evidence: string }) =>
    ({ name: f.name, cat: f.cat, level: f.level, cls: f.cls, because: f.because, aka: f.aka, evidence: f.evidence })),
};
writeFileSync(join(root, 'public/foods.json'), `${JSON.stringify(out)}\n`);
console.log(`foods.json: ${out.foods.length} foods, ${out.foods.reduce((n: number, f: { aka: string[] }) => n + f.aka.length, 0)} other names`);
