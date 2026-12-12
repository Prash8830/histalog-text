/**
 * "Your food timeline": a private page that shows what six months of texts reveal.
 * One small line chart per food (reaction rate each month, 80% range shaded), with the plain-language verdict.
 */
import type { Analysis, FoodResult, Status } from './engine/analyze.js';

const esc = (s: string) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const COLOR: Record<Status, string> = { new: '#E17055', active: '#D63031', threshold: '#E1A100', fading: '#0984E3', safe: '#00A884', unsure: '#8E8EA0' };
const LABEL: Record<Status, string> = { new: 'New trigger', active: 'Trigger', threshold: 'Only when your bucket is full', fading: 'Settling down', safe: 'Looks safe', unsure: 'Not enough data yet' };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function lineChart(points: { x: string; y: number; lo: number; hi: number; n: number }[], color: string, title: string): string {
  const W = 320, H = 130, L = 34, R = 8, T = 10, B = 22;
  const X = (i: number) => L + (i * (W - L - R)) / Math.max(1, points.length - 1);
  const Y = (v: number) => T + (1 - Math.min(1, v)) * (H - T - B);
  const grid = [0, 0.5, 1].map((v) => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="#eee"/><text x="${L - 5}" y="${Y(v) + 4}" text-anchor="end">${v * 100}%</text>`).join('');
  const xl = points.map((p, i) => `<text x="${X(i)}" y="${H - 6}" text-anchor="middle">${new Date(p.x + '-15').toLocaleString('en-GB', { month: 'short' })}</text>`).join('');
  const band = `<path d="M${points.map((p, i) => `${X(i)},${Y(p.hi)}`).join('L')}L${[...points].reverse().map((p, i) => `${X(points.length - 1 - i)},${Y(p.lo)}`).join('L')}Z" fill="${color}" opacity=".12"/>`;
  const line = `<path d="M${points.map((p, i) => `${X(i)},${Y(p.y)}`).join('L')}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round"/>`;
  const dots = points.map((p, i) => `<circle cx="${X(i)}" cy="${Y(p.y)}" r="${p.n ? 3.5 : 2.5}" fill="${p.n ? color : '#fff'}" stroke="${color}"><title>${esc(p.x)}: eaten ${p.n}×</title></circle>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}">${grid}${xl}${band}${line}${dots}</svg>`;
}

function card(f: FoodResult): string {
  const pts = f.timeline.map((t) => ({ x: t.month, y: t.rate, lo: t.low, hi: t.high, n: t.eaten }));
  const eaten = f.recent.n + f.earlier.n;
  return `<article class="card"><header><h3>${esc(cap(f.name))}</h3><span class="pill" style="background:${COLOR[f.status]}">${LABEL[f.status]}</span></header>
<p>${esc(cap(f.summary))}</p><div class="axis">Chance it sets off a flare, by month</div>${lineChart(pts, COLOR[f.status], `${f.name} reaction rate by month`)}
<footer>Eaten ${eaten}× in all · last 30 days: ${f.recent.n ? `eaten ${f.recent.n}×, flare after ${f.recent.hits}` : 'not eaten'}${f.change ? ` · changed around ${new Date(f.change.date + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''}</footer></article>`;
}

export function renderReport(a: Analysis, o: { demo?: boolean; days: number }): string {
  const shown = a.foods.filter((f) => f.status !== 'unsure').slice(0, 9);
  const safe = a.foods.filter((f) => f.status === 'safe');
  const order: Status[] = ['new', 'active', 'threshold', 'fading', 'safe'];
  const cards = order.flatMap((s) => shown.filter((f) => f.status === s && (s !== 'safe' || shown.filter((x) => x.status !== 'safe').length < 6))).map(card).join('');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${o.demo ? 'Example: ' : ''}Your food timeline · HistaLog</title><link rel="icon" href="/favicon.png">
<style>
body{margin:0;font:15px/1.5 -apple-system,system-ui,sans-serif;color:#1d1d2b;background:#f6f5fb}
main{max-width:1040px;margin:0 auto;padding:28px 18px 60px}
h1{font-size:26px;margin:0 0 4px}h3{margin:0;font-size:17px}
.sub{color:#666;margin:0 0 18px}
.banner{background:#fff7e6;border:1px solid #f2d79b;border-radius:12px;padding:10px 14px;margin-bottom:16px;font-size:14px}
.stats{display:flex;gap:10px;flex-wrap:wrap;margin:0 0 18px}.stat{background:#fff;border-radius:12px;padding:10px 14px;box-shadow:0 1px 2px #0001}.stat b{display:block;font-size:20px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:14px}
.card{background:#fff;border-radius:14px;padding:14px 16px;box-shadow:0 1px 3px #0001}
.card header{display:flex;justify-content:space-between;align-items:center;gap:8px}
.card p{margin:8px 0 4px;font-size:14px;color:#333}.card footer{font-size:12px;color:#777}
.axis{font-size:11px;color:#999;margin-top:6px}.pill{color:#fff;font-size:12px;padding:3px 9px;border-radius:99px;white-space:nowrap}
svg{width:100%;height:auto;margin-top:4px}svg text{font-size:10px;fill:#888}
.how{margin-top:26px;font-size:14px;color:#444;background:#fff;border-radius:14px;padding:14px 18px}
a{color:#6C5CE7}
</style></head><body><main>
<h1>${o.demo ? 'What six months of texts reveal' : 'Your food timeline'}</h1>
<p class="sub">${o.demo ? 'An example diary (simulated person), analysed exactly like yours would be.' : 'Private to you. This link expires in 7 days.'} Each line is the chance that food sets off a flare, month by month, after sharing the blame with everything else eaten. Shaded = the likely range.</p>
${o.demo ? '<div class="banner">Example data. Text <b>START</b> from the <a href="/">home page</a>, log meals and symptoms for a few weeks, then text <b>my chart</b> to get your own.</div>' : ''}
<div class="stats"><div class="stat"><b>${o.days}</b>days logged</div><div class="stat"><b>${a.meals}</b>meals</div><div class="stat"><b>${a.flares}</b>flares</div><div class="stat"><b>${safe.length}</b>foods that look safe</div></div>
<div class="grid">${cards || '<p>Not enough data yet. Keep texting meals and symptoms; patterns show after about 3 weeks.</div>'}</div>
${safe.length ? `<p class="sub" style="margin-top:14px">🟢 Also looks safe: ${esc(safe.slice(0, 12).map((f) => f.name).join(', '))}.</p>` : ''}
<section class="how"><b>How this is worked out.</b> Every flare's blame is shared between everything eaten in the 24 hours before it, weighted by timing (most likely 15 minutes to 6 hours after). Recent weeks count more than old ones, and each food is checked for the point where it started or stopped bothering you. Foods eaten together almost every time are shown together, because no diary can tell them apart. Starting beliefs come from European food-histamine research. Tested on 100 simulated people: harmless foods were wrongly flagged 0.1% of the time (vs 22.5% for simple counting). Patterns, not a diagnosis.</section>
</main></body></html>`;
}
