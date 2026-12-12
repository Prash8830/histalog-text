/**
 * HistaLog research engine.
 *
 *   discover → fetch → chunk → extract (LLM) → verify → grade → synthesise
 *
 * Every stage writes to research/.cache (or knowledge/ for results), so runs can resume and
 * each step can be inspected. The model only turns text into claims; code checks every claim's
 * quote against the source, and code (not the model) combines claims into food facts.
 *
 * Run: npx tsx research/pipeline.ts [all|discover|fetch|extract|synthesise]
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ALLOWED_HOSTS, QUERIES, type Tier } from './sources.js';
import { llmJson } from './llm.js';
import { canonical, FOODS, foodById } from '../lib/engine/foods.js';
import { classify } from '../lib/histamine.js';

const ROOT = new URL('..', import.meta.url).pathname;
const CACHE = join(ROOT, 'research/.cache');
const OUT = join(ROOT, 'knowledge');
mkdirSync(join(CACHE, 'docs'), { recursive: true });
mkdirSync(OUT, { recursive: true });

const readJson = <T>(p: string, d: T): T => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : d);
const writeJson = (p: string, v: unknown) => writeFileSync(p, JSON.stringify(v, null, 2));

export interface Doc {
  id: string; title: string; url: string; year: number; tier: Tier; journal?: string;
  pubTypes?: string[]; european?: boolean; citedBy?: number; source: 'europepmc' | 'official';
}

async function get(url: string): Promise<string> {
  const host = new URL(url).host;
  if (!ALLOWED_HOSTS.includes(host)) throw new Error(`not an allowed source: ${host}`);
  const res = await fetch(url, { headers: { 'User-Agent': 'HistaLog-research/1.0 (food-safety research)' }, signal: AbortSignal.timeout(45000) });
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  return res.text();
}

// ---------- 1. discover ----------

const EUROPE = /\b(austria|belgium|bulgaria|croatia|cyprus|czech|denmark|estonia|finland|france|germany|greece|hungary|ireland|italy|latvia|lithuania|luxembourg|malta|netherlands|poland|portugal|romania|slovakia|slovenia|spain|sweden|norway|iceland|switzerland|united kingdom|\buk\b|england|scotland)\b/i;

const ON_TOPIC = '(TITLE:histamine OR TITLE:"biogenic amine" OR TITLE:"biogenic amines" OR TITLE:"diamine oxidase" OR TITLE:"histamine intolerance")';

export async function discover(perQuery = 25, keep = 32): Promise<Doc[]> {
  const seen = new Map<string, Doc & { score: number }>();
  for (const q of QUERIES) {
    const query = `(${q}) AND ${ON_TOPIC} AND OPEN_ACCESS:y AND HAS_FT:y AND FIRST_PDATE:[2005-01-01 TO 2026-12-31] AND LANG:eng`;
    const url = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(query)}&format=json&resultType=core&pageSize=${perQuery}`;
    const j = JSON.parse(await get(url));
    j.resultList?.result?.forEach((r: any, rank: number) => {
      if (!r.pmcid || seen.has(r.pmcid)) return;
      const types: string[] = (r.pubTypeList?.pubType ?? []).map((t: string) => t.toLowerCase());
      const affils: string[] = (r.authorList?.author ?? []).flatMap((a: any) => (a.authorAffiliationDetailsList?.authorAffiliation ?? []).map((x: any) => String(x.affiliation ?? '')));
      const europeanShare = affils.length ? affils.filter((x) => EUROPE.test(x)).length / affils.length : 0;
      const european = europeanShare >= 0.5;
      const guideline = types.some((t) => t.includes('guideline') || t.includes('practice guideline')) || /\b(guideline|position paper|consensus)\b/i.test(r.title);
      const review = types.some((t) => t.includes('review'));
      // Europe first: keep European-led papers, plus international guidelines.
      if (!european && !guideline) return;
      const year = Number(r.pubYear) || 2000;
      const score = (guideline ? 4 : review ? 2.5 : 1) + europeanShare * 2 + Math.log10(1 + (r.citedByCount ?? 0)) * 0.7 + (year >= 2018 ? 1 : year >= 2012 ? 0.5 : 0) - rank * 0.05;
      seen.set(r.pmcid, {
        id: r.pmcid, title: r.title.replace(/<[^>]+>/g, ''), url: `https://europepmc.org/article/PMC/${r.pmcid}`, year, journal: r.journalInfo?.journal?.title,
        tier: guideline ? 'A' : 'B', pubTypes: types, european, citedBy: r.citedByCount ?? 0, source: 'europepmc', score,
      });
    });
  }
  const local = localOfficial();
  const docs: Doc[] = [...local, ...[...seen.values()].sort((a, b) => b.score - a.score).slice(0, keep).map(({ score, ...d }) => d)];
  writeJson(join(CACHE, 'docs.json'), docs);
  console.log(`discover: ${seen.size} on-topic European/guideline papers, kept ${docs.length} (${docs.filter((d) => d.tier === 'A').length} tier A, ${local.length} official files)`);
  return docs;
}

/**
 * Official EU documents (EFSA opinions, EUR-Lex, national agencies) block automated downloads.
 * Save them by hand as .txt or .html in research/official/ with a first line "TITLE | YEAR | URL"; they're read as tier A.
 */
function localOfficial(): Doc[] {
  const dir = join(ROOT, 'research/official');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /\.(txt|html?)$/i.test(f)).map((f) => {
    const [title, year, url] = readFileSync(join(dir, f), 'utf8').split('\n')[0].split('|').map((x) => x.trim());
    return { id: `official:${f.replace(/\.[^.]+$/, '')}`, title: title || f, url: url || '', year: Number(year) || 2020, tier: 'A' as Tier, source: 'official' as const, european: true };
  });
}

// ---------- 2. fetch + chunk ----------

const decode = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&nbsp;/g, ' ');
const strip = (s: string) => decode(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

/** Paragraphs and table rows from Europe PMC full-text XML or an HTML page. Tables keep their rows ("cheese | 10–2000 mg/kg"). */
export function blocks(markup: string): string[] {
  const out: string[] = [];
  const tables = markup.match(/<table[\s\S]*?<\/table>/gi) ?? [];
  for (const t of tables) {
    const caption = strip((t.match(/<caption[\s\S]*?<\/caption>/i) ?? [''])[0]);
    const rows = (t.match(/<tr[\s\S]*?<\/tr>/gi) ?? []).map((r) => (r.match(/<t[dh][\s\S]*?<\/t[dh]>/gi) ?? []).map(strip).join(' | '));
    for (let i = 0; i < rows.length; i += 25) out.push(`[TABLE${caption ? `: ${caption}` : ''}]\n${rows.slice(i, i + 25).join('\n')}`);
  }
  const body = markup.replace(/<table[\s\S]*?<\/table>/gi, ' ');
  for (const p of body.match(/<(p|abstract|li)[^>]*>[\s\S]*?<\/\1>/gi) ?? []) {
    const t = strip(p);
    if (t.length > 60) out.push(t);
  }
  return out;
}

const FOOD_WORDS = new RegExp(`\\b(${FOODS.flatMap((f) => f.words).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'i');
const TOPIC = /histamin|biogenic amine|diamine oxidase|\bDAO\b|liberat|mast cell/i;

export function chunk(bs: string[], max = 3500, cap = 10): string[] {
  const relevant = bs.filter((b) => TOPIC.test(b) && FOOD_WORDS.test(b))
    .map((b) => ({ b, s: (b.startsWith('[TABLE') ? 3 : 0) + (/\d+(\.\d+)?\s*(mg|µg|ug)\s*\/\s*(kg|l|100)/i.test(b) ? 2 : 0) + (b.match(FOOD_WORDS) ? 1 : 0) }))
    .sort((a, b) => b.s - a.s)
    .map((x) => x.b);
  const chunks: string[] = [];
  let cur = '';
  for (const b of relevant) {
    const piece = b.slice(0, max);
    if ((cur + '\n\n' + piece).length > max) { if (cur) chunks.push(cur); cur = piece; } else cur = cur ? `${cur}\n\n${piece}` : piece;
    if (chunks.length >= cap) break;
  }
  if (cur && chunks.length < cap) chunks.push(cur);
  return chunks;
}

export async function fetchAll(docs: Doc[]): Promise<void> {
  for (const d of docs) {
    const p = join(CACHE, 'docs', `${d.id}.json`);
    if (existsSync(p)) continue;
    try {
      const markup = d.source === 'europepmc'
        ? await get(`https://www.ebi.ac.uk/europepmc/webservices/rest/${d.id}/fullTextXML`)
        : readFileSync(join(ROOT, 'research/official', readdirSync(join(ROOT, 'research/official')).find((f) => f.startsWith(d.id.slice(9)))!), 'utf8');
      const bs = /<\w+[^>]*>/.test(markup) ? blocks(markup) : markup.split(/\n\s*\n/).map((x) => x.replace(/\s+/g, ' ').trim()).filter((x) => x.length > 60);
      const cs = chunk(bs);
      writeJson(p, { id: d.id, blocks: bs.length, chunks: cs });
      console.log(`fetch: ${d.id} ${bs.length} blocks → ${cs.length} chunks`);
    } catch (e) {
      console.warn(`fetch failed ${d.id}: ${(e as Error).message}`);
      writeJson(p, { id: d.id, blocks: 0, chunks: [], error: (e as Error).message });
    }
  }
}

// ---------- 3. extract (LLM) + 4. verify ----------

export type ClaimType = 'histamine_content' | 'liberator' | 'not_liberator' | 'dao_inhibitor' | 'low_histamine' | 'freshness' | 'other_amines' | 'commonly_reported_trigger';
export interface Claim {
  doc: string; food_text: string; food: string[]; type: ClaimType;
  min_mg_kg: number | null; max_mg_kg: number | null; note: string; quote: string;
}

const EXTRACT = `You extract food facts about histamine from scientific or official text for a food database.
Return JSON: {"claims":[{"food":"food exactly as named in the text","type":"histamine_content|liberator|not_liberator|dao_inhibitor|low_histamine|freshness|other_amines|commonly_reported_trigger","min_mg_kg":number|null,"max_mg_kg":number|null,"note":"max 20 words","quote":"the exact sentence or table row from the text that states it, copied character for character"}]}
Rules:
- Only claims the text states directly. No outside knowledge. If unsure, leave it out.
- histamine_content: measured or reported histamine amounts. Convert to mg/kg only when the unit is given (mg/100 g ×10; µg/g = mg/kg; mg/L ≈ mg/kg for drinks). Otherwise null.
- liberator: the text says the food releases histamine / is a histamine liberator. not_liberator: the text says it does not.
- dao_inhibitor: the text says it inhibits or blocks diamine oxidase (DAO).
- low_histamine: the text says the food is low in histamine or generally tolerated.
- freshness: storage, ripening, fermentation or leftovers raise histamine.
- commonly_reported_trigger: the text says patients commonly report symptoms after it.
- One claim per food. For a table row, quote the row exactly as given. Skip claims about drugs or non-foods.
- At most 25 claims.`;

const norm = (s: string) => s.toLowerCase().replace(/[‐‑‒–—−]/g, '-').replace(/[“”«»]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').replace(/\s*\|\s*/g, ' | ').trim();
const numbersIn = (s: string) => (s.replace(/(\d)[,\s](\d{3})\b/g, '$1$2').match(/\d+(?:\.\d+)?/g) ?? []).map(Number);

/** A claim survives only if its quote is really in the source text and its numbers are in the quote. */
export function verify(c: Omit<Claim, 'food'> & { food?: string[] }, source: string): string | null {
  if (!c.quote || c.quote.length < 12) return 'no quote';
  if (!norm(source).includes(norm(c.quote))) return 'quote not in source';
  const nums = numbersIn(c.quote);
  // Amounts may be unit-converted (×10 for mg/100 g, ÷1000 for µg/kg), so accept a number in the quote at those scales.
  for (const v of [c.min_mg_kg, c.max_mg_kg]) {
    if (v == null) continue;
    if (!nums.some((n) => [n, n * 10, n / 1000, n * 1000].some((x) => Math.abs(x - v) <= Math.max(0.01, v * 0.02)))) return `number ${v} not in quote`;
  }
  if (!c.food?.length) return 'food not in vocabulary';
  return null;
}

async function pool<T, R>(xs: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < xs.length) { const k = i++; out[k] = await f(xs[k]); } }));
  return out;
}

export async function extractAll(docs: Doc[]): Promise<{ kept: Claim[]; dropped: { why: string; claim: any }[] }> {
  const jobs: { doc: string; chunk: string; key: string }[] = [];
  for (const d of docs) {
    const cached = readJson<{ chunks: string[] }>(join(CACHE, 'docs', `${d.id}.json`), { chunks: [] });
    cached.chunks.forEach((c, i) => jobs.push({ doc: d.id, chunk: c, key: `${d.id}#${i}` }));
  }
  const store = readJson<Record<string, any[]>>(join(CACHE, 'extracted.json'), {});
  const todo = jobs.filter((j) => !store[j.key]);
  console.log(`extract: ${jobs.length} chunks, ${todo.length} to send to the model`);
  let done = 0;
  await pool(todo, 2, async (j) => {
    try {
      const r = await llmJson(EXTRACT, `TEXT:\n${j.chunk}`);
      store[j.key] = Array.isArray(r?.claims) ? r.claims : [];
    } catch (e) {
      console.warn(`extract failed ${j.key}: ${(e as Error).message}`);
    }
    if (++done % 10 === 0) { writeJson(join(CACHE, 'extracted.json'), store); console.log(`  ${done}/${todo.length}`); }
  });
  writeJson(join(CACHE, 'extracted.json'), store);

  const kept: Claim[] = [];
  const dropped: { why: string; claim: any }[] = [];
  for (const j of jobs) {
    for (const raw of store[j.key] ?? []) {
      const c = {
        doc: j.doc, food_text: String(raw.food ?? ''), food: canonical(String(raw.food ?? '')), type: raw.type as ClaimType,
        min_mg_kg: typeof raw.min_mg_kg === 'number' ? raw.min_mg_kg : null, max_mg_kg: typeof raw.max_mg_kg === 'number' ? raw.max_mg_kg : null,
        note: String(raw.note ?? '').slice(0, 200), quote: String(raw.quote ?? ''),
      };
      const why = verify(c, j.chunk);
      if (why) dropped.push({ why, claim: c }); else kept.push(c);
    }
  }
  writeFileSync(join(OUT, 'claims.jsonl'), kept.map((c) => JSON.stringify(c)).join('\n') + '\n');
  writeJson(join(CACHE, 'dropped.json'), dropped);
  const reasons = dropped.reduce<Record<string, number>>((a, d) => ((a[d.why.replace(/\d.*$/, 'N')] = (a[d.why.replace(/\d.*$/, 'N')] ?? 0) + 1), a), {});
  console.log(`verify: kept ${kept.length}, dropped ${dropped.length}`, reasons);
  return { kept, dropped };
}

// ---------- 5. grade + 6. synthesise ----------

export type FoodClass = 'high' | 'liberator' | 'dao_blocker' | 'medium' | 'low';
export interface FoodFact {
  id: string; name: string; group: string;
  class: FoodClass | 'unknown';
  /** Starting belief for the personal analysis: how many times more likely a flare is after this food, before any personal data. */
  prior_lift: number;
  histamine_mg_kg: { typical: number | null; high: number | null; n: number };
  liberator: boolean; dao_blocker: boolean; freshness_sensitive: boolean;
  /** 0–1: how much of the weighted evidence agrees with the class. */
  agreement: number;
  evidence: number;
  old_class: string;
  changed: boolean;
  sources: { doc: string; title: string; year: number; tier: Tier; url: string; type: ClaimType; quote: string }[];
  status: 'proposed';
}

export const PRIOR_LIFT: Record<FoodClass | 'unknown', number> = { high: 2.0, liberator: 1.7, dao_blocker: 1.7, medium: 1.3, low: 1.0, unknown: 1.15 };
const TIER_W: Record<Tier, number> = { A: 3, B: 2, C: 1 };
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };

/**
 * Plain, auditable rules (amounts in mg/kg):
 *   high      typical ≥ 20, or some measurement ≥ 100 from a tier A/B source, or tier-weighted "trigger" reports ≥ 4
 *   liberator weighted liberator claims > weighted not_liberator claims
 *   dao       any DAO-inhibitor claim
 *   medium    typical 5–20
 *   low       typical < 5 or "low histamine" claims and nothing pointing up
 * When the evidence points two ways, the more careful class wins and agreement drops.
 */
/**
 * Table rows from amine tables usually list several amines side by side (histamine, tyramine, putrescine…).
 * A verified quote proves the number is in the row, not that it is the histamine column, so such amounts
 * are held back for a human to check instead of driving the food's class.
 */
export function ambiguousTableRow(c: Claim): boolean {
  if (c.type !== 'histamine_content') return false;
  const cells = c.quote.split('|').length - 1 || c.quote.split(' / ').length - 1;
  return cells >= 3 && !/histamin/i.test(c.quote);
}

export function synthesise(allClaims: Claim[], docs: Doc[]): FoodFact[] {
  const held = allClaims.filter(ambiguousTableRow);
  const claims = allClaims.filter((c) => !ambiguousTableRow(c));
  writeJson(join(OUT, 'held-for-review.json'), held);
  const docById = new Map(docs.map((d) => [d.id, d]));
  const facts: FoodFact[] = [];
  for (const f of FOODS) {
    const cs = claims.filter((c) => c.food.includes(f.id));
    const w = (c: Claim) => { const d = docById.get(c.doc); return d ? TIER_W[d.tier] * (d.year >= 2015 ? 1 : 0.8) : 1; };
    const sum = (t: ClaimType) => cs.filter((c) => c.type === t).reduce((a, c) => a + w(c), 0);
    const amounts = cs.filter((c) => c.type === 'histamine_content' && (c.max_mg_kg ?? c.min_mg_kg) != null);
    const tops = amounts.map((c) => c.max_mg_kg ?? c.min_mg_kg!) as number[];
    const typical = median(amounts.map((c) => (c.min_mg_kg != null && c.max_mg_kg != null ? Math.sqrt(Math.max(c.min_mg_kg, 0.1) * c.max_mg_kg) : (c.max_mg_kg ?? c.min_mg_kg)!)));
    const high = tops.length ? Math.max(...tops) : null;
    const lib = sum('liberator') - sum('not_liberator');
    const dao = sum('dao_inhibitor');
    const trig = sum('commonly_reported_trigger');
    const lowW = sum('low_histamine');
    const up: [FoodClass, number][] = [];
    if ((typical != null && typical >= 20) || (high != null && high >= 100)) up.push(['high', amounts.reduce((a, c) => a + w(c), 0)]);
    if (trig >= 4) up.push(['high', trig]);
    if (lib > 0) up.push(['liberator', lib]);
    if (dao > 0) up.push(['dao_blocker', dao]);
    let cls: FoodFact['class'] = 'unknown';
    const rank: Record<FoodClass, number> = { high: 4, liberator: 3, dao_blocker: 3, medium: 1, low: 0 };
    if (up.length) cls = up.sort((a, b) => rank[b[0]] - rank[a[0]] || b[1] - a[1])[0][0];
    else if (typical != null && typical >= 5) cls = 'medium';
    else if ((typical != null && typical < 5) || lowW > 0) cls = 'low';
    const total = cs.reduce((a, c) => a + w(c), 0);
    const against = cls === 'low' ? up.reduce((a, x) => a + x[1], 0) : cls === 'unknown' ? 0 : lowW;
    const old = classify(f.words[0]);
    facts.push({
      id: f.id, name: f.name, group: f.group, class: cls, prior_lift: PRIOR_LIFT[cls],
      histamine_mg_kg: { typical: typical != null ? Math.round(typical * 10) / 10 : null, high, n: amounts.length },
      liberator: lib > 0, dao_blocker: dao > 0, freshness_sensitive: sum('freshness') > 0,
      agreement: total ? Math.round((1 - against / total) * 100) / 100 : 0,
      evidence: Math.round(total * 10) / 10,
      old_class: old, changed: cls !== 'unknown' && cls !== old,
      sources: cs.slice(0, 12).map((c) => {
        const d = docById.get(c.doc)!;
        return { doc: c.doc, title: d?.title ?? c.doc, year: d?.year ?? 0, tier: d?.tier ?? 'C', url: d?.url ?? '', type: c.type, quote: c.quote.slice(0, 400) };
      }),
      status: 'proposed',
    });
  }
  writeJson(join(OUT, 'foods.json'), { generated: new Date().toISOString(), rules: 'see research/pipeline.ts synthesise()', foods: facts });
  writeJson(join(OUT, 'sources.json'), docs);
  const changed = facts.filter((x) => x.changed);
  writeFileSync(join(OUT, 'REVIEW.md'), [
    '# Proposed food facts: review before use',
    '',
    `Generated ${new Date().toISOString().slice(0, 10)} from ${docs.length} sources (${docs.filter((d) => d.tier === 'A').length} tier A).`,
    `${facts.filter((x) => x.class !== 'unknown').length} of ${facts.length} foods have evidence. ${changed.length} differ from the current hand-written table.`,
    `${held.length} amounts from multi-column amine tables are held back in held-for-review.json: the quote is real, but which column is histamine needs a human check.`,
    '',
    '| Food | Current | Research says | Typical mg/kg | Agreement | Evidence | Example source |',
    '|---|---|---|---|---|---|---|',
    ...facts.filter((x) => x.class !== 'unknown').sort((a, b) => Number(b.changed) - Number(a.changed) || b.evidence - a.evidence).map((x) =>
      `| ${x.name} | ${x.old_class} | ${x.changed ? '**' + x.class + '**' : x.class} | ${x.histamine_mg_kg.typical ?? '–'} | ${Math.round(x.agreement * 100)}% | ${x.evidence} | ${x.sources[0] ? `[${x.sources[0].doc}](${x.sources[0].url}) “${x.sources[0].quote.slice(0, 90).replace(/\|/g, '/')}…”` : ''} |`),
    '',
    `No evidence found: ${facts.filter((x) => x.class === 'unknown').map((x) => x.name).join(', ')}.`,
  ].join('\n'));
  console.log(`synthesise: ${facts.filter((x) => x.class !== 'unknown').length}/${facts.length} foods with evidence, ${changed.length} differ from the current table`);
  return facts;
}

// ---------- CLI ----------

if (import.meta.url === `file://${process.argv[1]}`) {
  const step = process.argv[2] ?? 'all';
  const docs = step === 'all' || step === 'discover' ? await discover() : readJson<Doc[]>(join(CACHE, 'docs.json'), []);
  if (step === 'all' || step === 'fetch') await fetchAll(docs);
  let claims: Claim[] = [];
  if (step === 'all' || step === 'extract') claims = (await extractAll(docs)).kept;
  else claims = existsSync(join(OUT, 'claims.jsonl')) ? readFileSync(join(OUT, 'claims.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  if (step !== 'discover' && step !== 'fetch') synthesise(claims, docs);
}

export { foodById };
