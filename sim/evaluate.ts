/**
 * Scores the v2 analysis against the old method on simulated people with a known truth,
 * and writes sim/report.html (line charts) and sim/results.json.
 * Run: npx tsx sim/evaluate.ts [people=40]
 */
import { writeFileSync, existsSync, readFileSync } from 'node:fs';
import { analyze, legacy, type Analysis } from '../lib/engine/analyze.js';
import { canonical, foodById } from '../lib/engine/foods.js';
import { tablePriors, researchPriors } from '../lib/engine/priors.js';
import { simulate } from './simulate.js';

const N = Number(process.argv.find((a, i) => i >= 2 && /^\d+$/.test(a)) ?? 40);
const today = '2026-12-12';
const kPath = new URL('../knowledge/foods.json', import.meta.url).pathname;
// Default: the same hand-written table the live bot uses. `--research` tries the (unreviewed) research engine output instead.
const useResearch = process.argv.includes('--research') && existsSync(kPath);
const priors = useResearch ? researchPriors(JSON.parse(readFileSync(kPath, 'utf8'))) : tablePriors();

type Row = { role: string; v2: boolean; old: boolean; eaten: number; caused?: number };
const rows: Row[] = [];
let v2Fp = 0, oldFp = 0, innocentSeen = 0, v2Safe = 0, oldSafe = 0, ms = 0;
let example: { a: Analysis; truth: any } | null = null;
const status = (a: Analysis, id: string) => a.foods.find((f) => f.members.includes(id))?.status ?? 'unsure';

for (let s = 1; s <= N; s++) {
  const { entries, truth } = simulate(s, today);
  const t0 = Date.now();
  const a = analyze(entries, { today, priors });
  ms += Date.now() - t0;
  const old = legacy(entries);
  const oldIds = new Set(old.triggers.flatMap(canonical));
  const oldSafeIds = new Set(old.safe.flatMap(canonical));
  const eaten = (id: string, from = '0000') => entries.filter((e) => e.kind === 'meal' && e.date >= from && canonical([e.data.name, ...(e.data.ingredients ?? [])].join(' , ')).includes(id)).length;
  const recentFrom = new Date(Date.parse(today) - 30 * 864e5).toISOString().slice(0, 10);
  // What a correct answer is for each planted role. The old method has no notion of time, so for "fading" it is right only if it stops flagging.
  rows.push({ role: 'Steady trigger', v2: ['active', 'new'].includes(status(a, truth.steady)), old: oldIds.has(truth.steady), eaten: eaten(truth.steady) });
  rows.push({ role: 'New trigger (last 2–4 weeks)', v2: ['new', 'active'].includes(status(a, truth.fresh)), old: oldIds.has(truth.fresh), eaten: eaten(truth.fresh, truth.freshFrom) });
  rows.push({ role: 'Faded trigger', v2: ['fading', 'safe', 'unsure'].includes(status(a, truth.fading)) && status(a, truth.fading) !== 'unsure' || status(a, truth.fading) === 'fading', old: !oldIds.has(truth.fading), eaten: eaten(truth.fading, recentFrom) });
  rows.push({ role: 'Full-bucket-only trigger', v2: ['threshold', 'active'].includes(status(a, truth.threshold)), old: oldIds.has(truth.threshold), eaten: eaten(truth.threshold), caused: truth.caused[truth.threshold] ?? 0 });
  for (const id of truth.innocent) {
    if (eaten(id) < 6) continue;
    innocentSeen++;
    const st = status(a, id);
    if (['active', 'new', 'threshold'].includes(st)) v2Fp++;
    if (oldIds.has(id)) oldFp++;
    if (st === 'safe') v2Safe++;
    if (oldSafeIds.has(id)) oldSafe++;
  }
  if (!example && status(a, truth.fresh) === 'new' && status(a, truth.fading) === 'fading') example = { a, truth };
}
if (!example) { const { entries, truth } = simulate(1, today); example = { a: analyze(entries, { today, priors }), truth }; }

const roles = [...new Set(rows.map((r) => r.role))];
const summary = roles.map((role) => {
  const rs = rows.filter((r) => r.role === role);
  const detectable = rs.filter((r) => r.eaten >= 3 && (r.caused == null || r.caused >= 3));
  const pct = (xs: Row[], k: 'v2' | 'old') => Math.round((100 * xs.filter((r) => r[k]).length) / Math.max(1, xs.length));
  return { role, people: rs.length, detectable: detectable.length, v2: pct(detectable, 'v2'), old: pct(detectable, 'old') };
});
const fp = { innocent_food_checks: innocentSeen, v2_false_alarms: Math.round((1000 * v2Fp) / innocentSeen) / 10, old_false_alarms: Math.round((1000 * oldFp) / innocentSeen) / 10, v2_called_safe: Math.round((1000 * v2Safe) / innocentSeen) / 10, old_called_safe: Math.round((1000 * oldSafe) / innocentSeen) / 10 };
const out = { people: N, today, avg_ms: Math.round(ms / N), summary, false_alarms: fp, priors: useResearch ? 'research' : 'table' };
writeFileSync(new URL(useResearch ? 'results-research.json' : 'results.json', import.meta.url), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));

// ---------- report.html ----------
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const COLORS = ['#6C5CE7', '#E17055', '#00B894', '#0984E3', '#FDCB6E'];
function lineChart(series: { name: string; pts: { x: string; y: number; lo: number; hi: number; n: number }[] }[], title: string): string {
  const W = 640, Hh = 260, L = 44, R = 16, T = 28, B = 36;
  const xs = series[0].pts.map((p) => p.x);
  const X = (i: number) => L + (i * (W - L - R)) / Math.max(1, xs.length - 1);
  const Y = (v: number) => T + (1 - v) * (Hh - T - B);
  const grid = [0, 0.25, 0.5, 0.75, 1].map((v) => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" class="g"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${v * 100}%</text>`).join('');
  const xl = xs.map((x, i) => `<text x="${X(i)}" y="${Hh - 12}" text-anchor="middle">${new Date(x + '-01').toLocaleString('en-GB', { month: 'short' })}</text>`).join('');
  const body = series.map((s, k) => {
    const c = COLORS[k % COLORS.length];
    const band = `<path d="M${s.pts.map((p, i) => `${X(i)},${Y(p.hi)}`).join('L')}L${[...s.pts].reverse().map((p, i) => `${X(s.pts.length - 1 - i)},${Y(p.lo)}`).join('L')}Z" fill="${c}" opacity=".10"/>`;
    const line = `<path d="M${s.pts.map((p, i) => `${X(i)},${Y(p.y)}`).join('L')}" fill="none" stroke="${c}" stroke-width="2.5"/>`;
    const dots = s.pts.map((p, i) => `<circle cx="${X(i)}" cy="${Y(p.y)}" r="${p.n ? 4 : 2}" fill="${p.n ? c : '#fff'}" stroke="${c}"><title>${esc(s.name)} ${p.x}: ${Math.round(p.y * 100)}% (eaten ${p.n}×)</title></circle>`).join('');
    return band + line + dots;
  }).join('');
  const legend = series.map((s, k) => `<span><i style="background:${COLORS[k % COLORS.length]}"></i>${esc(s.name)}</span>`).join('');
  return `<figure><figcaption>${esc(title)}</figcaption><svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="${esc(title)}">${grid}${xl}${body}</svg><div class="lg">${legend}</div></figure>`;
}
const ex = example!;
const pick = [ex.truth.steady, ex.truth.fresh, ex.truth.fading, ex.truth.threshold];
const exSeries = pick.map((id) => ex.a.foods.find((f) => f.members.includes(id))).filter(Boolean).map((f) => ({ name: `${foodById.get(f!.food)?.name ?? f!.food} (${f!.status})`, pts: f!.timeline.map((t) => ({ x: t.month, y: t.rate, lo: t.low, hi: t.high, n: t.eaten })) }));
const bar = (v: number, c: string) => `<div class="bar"><b style="width:${v}%;background:${c}"></b><span>${v}%</span></div>`;
const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>HistaLog trigger analysis v2: evaluation</title>
<style>body{font:15px/1.5 -apple-system,system-ui,sans-serif;max-width:860px;margin:32px auto;padding:0 18px;color:#222}h1{font-size:24px}h2{font-size:18px;margin-top:32px}table{border-collapse:collapse;width:100%}td,th{padding:8px;border-bottom:1px solid #eee;text-align:left;vertical-align:middle}.bar{position:relative;background:#f1f0fb;height:20px;border-radius:4px;min-width:140px}.bar b{display:block;height:100%;border-radius:4px}.bar span{position:absolute;right:6px;top:0;font-size:12px}figure{margin:16px 0;padding:12px;border:1px solid #eee;border-radius:10px}figcaption{font-weight:600;margin-bottom:6px}svg{width:100%;height:auto}svg text{font-size:11px;fill:#777}.g{stroke:#eee}.lg span{margin-right:14px;font-size:13px}.lg i{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:5px}.note{color:#666;font-size:13px}ul.h li{margin:4px 0}</style></head><body>
<h1>HistaLog trigger analysis v2: does it read a diary better?</h1>
<p>${N} simulated people, six months each, with triggers planted on purpose: one steady, one new (started 2–4 weeks ago), one that faded months ago, and one that only bites on full-bucket days. Diaries have gaps, random flares, short-sleep and stressed days, and varied food words. Old = the app's current method (24 h window, every day equal, full blame to every ingredient). Starting beliefs: ${out.priors === 'research' ? 'research engine' : 'hand-written table'}.</p>
<h2>Did it find the planted trigger?</h2><p class="note">Only people who ate the food at least 3 times in the relevant period count (for full-bucket-only, people where it really caused 3+ flares).</p>
<table><tr><th>Planted</th><th>People</th><th>v2</th><th>Old</th></tr>${summary.map((s) => `<tr><td>${s.role}</td><td>${s.detectable}</td><td>${bar(s.v2, '#6C5CE7')}</td><td>${bar(s.old, '#b2bec3')}</td></tr>`).join('')}</table>
<h2>False alarms on harmless foods</h2>
<table><tr><th></th><th>v2</th><th>Old</th></tr><tr><td>Harmless food wrongly called a trigger</td><td>${bar(fp.v2_false_alarms, '#E17055')}</td><td>${bar(fp.old_false_alarms, '#b2bec3')}</td></tr><tr><td>Harmless food correctly called safe</td><td>${bar(fp.v2_called_safe, '#00B894')}</td><td>${bar(fp.old_called_safe, '#b2bec3')}</td></tr></table>
<p class="note">${fp.innocent_food_checks} checks of harmless foods eaten 6+ times. v2 takes ${out.avg_ms} ms per six-month diary.</p>
<h2>One person, month by month</h2><p class="note">Line = this person's own reaction rate for the food each month; shaded = 80% range; hollow dot = not eaten that month.</p>
${lineChart(exSeries, 'Reaction rate per month')}
<p><b>What v2 would text them:</b></p><ul class="h">${ex.a.headline.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>
<p class="note">Truth for this person: steady ${ex.truth.steady}, new ${ex.truth.fresh} from ${ex.truth.freshFrom}, faded ${ex.truth.fading} by ${ex.truth.fadedBy}, full-bucket-only ${ex.truth.threshold}.</p>
</body></html>`;
if (!useResearch) writeFileSync(new URL('report.html', import.meta.url), html);
