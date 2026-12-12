import { recentTurns, stats } from '../lib/store.js';
import { badgeText } from '../lib/nebius.js';

/** Public, redacted mirror of the last five conversation turns (no phone numbers, no names). */
export async function GET(req: Request): Promise<Response> {
  const source = new URL(req.url).searchParams.get('source') ?? undefined;
  try {
    const [turns, s] = await Promise.all([recentTurns(5, source === 'imessage' || source === 'web' ? source : undefined), stats()]);
    const withModel = (turns ?? []).find((t: any) => t.model);
    const nebius = withModel
      ? { provider: 'nebius-token-factory', model: withModel.model, latency_ms: withModel.llm_ms, tokens_per_sec: withModel.tokens_per_sec !== null ? Number(withModel.tokens_per_sec) : null, badge_text: badgeText({ model: withModel.model, latencyMs: withModel.llm_ms, tokensPerSec: withModel.tokens_per_sec !== null ? Number(withModel.tokens_per_sec) : null }) }
      : null;
    return Response.json({ turns, nebius, ...s }, { headers: { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' } });
  } catch (e) {
    console.error('turns', (e as Error).message);
    return Response.json({ turns: [], nebius: null, error: 'mirror unavailable' }, { headers: { 'Cache-Control': 'no-store' } });
  }
}
