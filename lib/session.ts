import type { DiaryEntry, Effect } from './brain.js';

/**
 * The web playground keeps its diary in the browser and sends it back with each message,
 * so the bucket and triggers build up across texts just like a real iMessage diary.
 */
export interface Session { entries: DiaryEntry[]; triggers: string[] }

const KINDS = new Set(['meal', 'symptom', 'scale', 'sleep', 'counter', 'toggle', 'med']);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Accept only well-formed entries from the client, within size limits. Returns null if there's no usable session. */
export function readSession(raw: unknown): Session | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as any;
  if (!Array.isArray(r.entries) || JSON.stringify(r).length > 60000) return null;
  const entries: DiaryEntry[] = r.entries.slice(-120).filter((e: any) =>
    e && typeof e.uid === 'string' && e.uid.length <= 80 && KINDS.has(e.kind) && typeof e.date === 'string' && DATE.test(e.date) &&
    typeof e.ts === 'string' && !Number.isNaN(Date.parse(e.ts)) && (e.value === null || typeof e.value === 'number') &&
    e.data && typeof e.data === 'object' && !Array.isArray(e.data),
  ).map((e: any) => ({ uid: e.uid, kind: e.kind, date: e.date, ts: e.ts, value: e.value, data: e.data }));
  const triggers = Array.isArray(r.triggers) ? r.triggers.filter((t: any) => typeof t === 'string').map((t: string) => t.slice(0, 60)).slice(0, 30) : [];
  return { entries, triggers };
}

/** Apply the brain's effects to a session (puts, deletes, remembered trigger foods). */
export function applyToSession(s: Session, effects: Effect[]): Session {
  const byUid = new Map(s.entries.map((e) => [e.uid, e]));
  let triggers = s.triggers;
  for (const e of effects) {
    if (e.type === 'put') byUid.set(e.uid, { uid: e.uid, ...e.entry });
    else if (e.type === 'delete') byUid.delete(e.uid);
    else if (e.type === 'texter' && e.patch.triggers) triggers = e.patch.triggers;
  }
  return { entries: [...byUid.values()].sort((a, b) => a.ts.localeCompare(b.ts)), triggers };
}
