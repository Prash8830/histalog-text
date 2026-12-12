import { recentTurns, stats } from '../lib/store.js';
import { badgeText } from '../lib/nebius.js';

/** Public, redacted mirror of the last five conversation turns (no phone numbers, no names). */
export async function GET(req: Request): Promise<Response> {
  const source = new URL(req.url).searchParams.get('source') ?? undefined;
  try {
    // Real iMessage turns by default; ?source=web or ?source=all for the playground too.
    const [turns, s] = await Promise.all([recentTurns(5, source === 'all' ? undefined : source === 'web' ? 'web' : 'imessage'), stats()]);
    if (!turns?.some((t: any) => t.model)) {
      const web = await recentTurns(5, 'web');
      const m = web?.find((t: any) => t.model);
      if (m) (turns as any[]).push({ ...m, _badgeOnly: true });
    }
    const withModel = (turns ?? []).find((t: any) => t.model);
    const shown = (turns ?? []).filter((t: any) => !t._badgeOnly);
    const nebius = withModel
      ? { provider: 'nebius-token-factory', model: withModel.model, latency_ms: withModel.llm_ms, tokens_per_sec: withModel.tokens_per_sec !== null ? Number(withModel.tokens_per_sec) : null, badge_text: badgeText({ model: withModel.model, latencyMs: withModel.llm_ms, tokensPerSec: withModel.tokens_per_sec !== null ? Number(withModel.tokens_per_sec) : null }) }
      : null;
    return Response.json({ turns: shown, nebius, ...s }, { headers: { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' } });
  } catch (e) {
    console.error('turns', (e as Error).message);
    return Response.json({ turns: [], nebius: null, error: 'mirror unavailable' }, { headers: { 'Cache-Control': 'no-store' } });
  }
}
