/**
 * One small JSON-out model call, behind a switch: Gemini for development (cheap),
 * Nebius Token Factory in production. LLM_PROVIDER=gemini|nebius.
 */
import { complete } from '../lib/nebius.js';

let start = 0;

/** The first complete JSON object in a model reply (ignores anything after it). */
export function firstJson(text: string): any {
  const i = text.indexOf('{');
  let depth = 0, inStr = false;
  for (let k = i; k < text.length; k++) {
    const c = text[k];
    if (inStr) { if (c === '\\') k++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}' && --depth === 0) return JSON.parse(text.slice(i, k + 1));
  }
  return JSON.parse(text.slice(i));
}

export async function llmJson(system: string, user: string): Promise<any> {
  const provider = (process.env.LLM_PROVIDER || 'gemini').toLowerCase();
  if (provider === 'nebius') {
    const r = await complete([{ role: 'system', content: system }, { role: 'user', content: user }], { maxTokens: 4000 });
    return JSON.parse(r.text.slice(r.text.indexOf('{'), r.text.lastIndexOf('}') + 1));
  }
  // Free-tier quotas are per model, so on 429 move to the next one.
  const models = [process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-2.5-flash', 'gemini-3.5-flash'];
  for (let attempt = 0; attempt < models.length * 2; attempt++) {
    const model = models[(start + attempt) % models.length];
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY || '' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json', maxOutputTokens: 6000 },
      }),
      signal: AbortSignal.timeout(90000),
    }).catch(() => null);
    if (!res || res.status === 429 || res.status >= 500) { if (res?.status === 429) start = (start + 1) % models.length; await new Promise((r) => setTimeout(r, 1500)); continue; }
    if (!res.ok) throw new Error(`Gemini ${model} ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const j: any = await res.json();
    const text: string = j.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? '').join('') ?? '';
    return firstJson(text);
  }
  throw new Error('Gemini kept failing');
}
