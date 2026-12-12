// Server-only client for Nebius Token Factory (OpenAI-compatible). Adapted from the
// nerdconf/shipmas-starter `nebius-open` kit: hard timeout + live telemetry for the badge.
export const NEBIUS_DEFAULT_BASE_URL = 'https://api.tokenfactory.nebius.com/v1';

export interface NebiusTelemetry {
  provider: 'nebius-token-factory';
  model: string;
  latencyMs: number;
  completionTokens: number | null;
  tokensPerSec: number | null;
}

export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }

export interface NebiusResult { text: string; telemetry: NebiusTelemetry }

async function once(model: string, messages: ChatMessage[], o: { json?: boolean; maxTokens?: number; timeoutMs: number }): Promise<NebiusResult> {
  const apiKey = (process.env.NEBIUS_API_KEY || '').trim();
  if (!apiKey) throw new Error('Missing NEBIUS_API_KEY');
  const baseURL = (process.env.NEBIUS_BASE_URL || NEBIUS_DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
  const started = performance.now();
  const res = await fetch(`${baseURL}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      max_tokens: o.maxTokens ?? 700,
      reasoning_effort: 'low',
      ...(o.json ? { response_format: { type: 'json_object' } } : {}),
      messages,
    }),
    signal: AbortSignal.timeout(o.timeoutMs),
  });
  if (!res.ok) throw new Error(`Nebius HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
  const data = (await res.json()) as {
    model?: string;
    usage?: { completion_tokens?: number };
    choices?: { message?: { content?: string | null } }[];
  };
  const latencyMs = Math.max(1, Math.round(performance.now() - started));
  const text = (data.choices?.[0]?.message?.content || '').trim();
  if (!text) throw new Error('Nebius returned an empty answer');
  const completionTokens = typeof data.usage?.completion_tokens === 'number' ? data.usage.completion_tokens : null;
  return {
    text,
    telemetry: {
      provider: 'nebius-token-factory',
      model: data.model || model,
      latencyMs,
      completionTokens,
      tokensPerSec: completionTokens ? Number(((completionTokens / latencyMs) * 1000).toFixed(1)) : null,
    },
  };
}

/**
 * Primary model first. If it hasn't answered within HEDGE_MS (or fails), the fallback model races it,
 * so a slow or overloaded worker never pushes a text reply past a few seconds.
 */
const HEDGE_MS = 1800;
export async function complete(messages: ChatMessage[], o: { json?: boolean; maxTokens?: number } = {}): Promise<NebiusResult> {
  const primary = (process.env.NEBIUS_MODEL_ID || 'openai/gpt-oss-120b').trim();
  const fallback = (process.env.NEBIUS_FALLBACK_MODEL_ID || 'deepseek-ai/DeepSeek-V4.1-Flash-1017-fast').trim();
  return new Promise((resolve, reject) => {
    let settled = false;
    let failures = 0;
    let started = 1;
    const win = (r: NebiusResult) => { if (!settled) { settled = true; resolve(r); } };
    const lose = (e: Error) => { failures++; console.warn('nebius:', e.message); if (failures === 2) reject(e); else startFallback(); };
    const startFallback = () => {
      if (settled || started === 2) return;
      started = 2;
      once(fallback, messages, { ...o, timeoutMs: 4500 }).then(win, lose);
    };
    once(primary, messages, { ...o, timeoutMs: 6000 }).then(win, lose);
    setTimeout(startFallback, HEDGE_MS);
  });
}

export const badgeText = (t: Pick<NebiusTelemetry, 'model' | 'latencyMs' | 'tokensPerSec'>) =>
  `Nebius Token Factory | ${[t.model, `${t.latencyMs} ms`, t.tokensPerSec != null ? `${t.tokensPerSec} tok/s` : ''].filter(Boolean).join(' | ')}`;
