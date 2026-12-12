import { analyze, type DiaryEntryLike } from '../lib/engine/analyze.js';
import { tablePriors } from '../lib/engine/priors.js';
import { renderReport } from '../lib/report.js';
import { readReportToken } from '../lib/token.js';
import { diaryEntries } from '../lib/store.js';
import { simulate } from '../sim/simulate.js';

const html = (body: string, status = 200) => new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' } });
// A fixed simulated person (coffee: trigger, tomato: new, banana: settling down, tinned fish: full-bucket only), so the example is stable.
const DEMO_SEED = 8;
const DEMO_TODAY = '2026-12-12';

/** GET /api/report?demo=1 (example person) or ?t=<private token from "my chart">. */
export async function GET(req: Request): Promise<Response> {
  const q = new URL(req.url).searchParams;
  let today = new Date().toISOString().slice(0, 10);
  let entries: DiaryEntryLike[];
  let demo = false;
  if (q.get('demo')) {
    demo = true;
    today = DEMO_TODAY;
    entries = simulate(DEMO_SEED, DEMO_TODAY).entries;
  } else {
    const diaryId = readReportToken(q.get('t') ?? '');
    if (!diaryId) return html('<!DOCTYPE html><meta name="viewport" content="width=device-width"><p style="font:16px system-ui;padding:24px">This link has expired or isn’t valid. Text <b>my chart</b> to HistaLog for a fresh one.</p>', 404);
    const since = new Date(Date.now() - 180 * 864e5).toISOString().slice(0, 10);
    entries = await diaryEntries(diaryId, since);
  }
  const a = analyze(entries, { today, priors: tablePriors() });
  return html(renderReport(a, { demo, days: new Set(entries.map((e) => e.date)).size }));
}
