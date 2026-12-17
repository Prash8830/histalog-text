import { createHash } from 'node:crypto';
import type { DiaryEntry, Effect, Texter } from './brain.js';

/** Server-side Supabase access (secret key; tables have RLS on with no public policies). */
const url = () => (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const key = () => process.env.SUPABASE_SERVICE_KEY || '';

export async function rest(path: string, init: RequestInit & { prefer?: string } = {}): Promise<any> {
  const res = await fetch(`${url()}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: key(),
      'Content-Type': 'application/json',
      ...(init.prefer ? { Prefer: init.prefer } : {}),
    },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`Supabase ${res.status} on ${path.split('?')[0]}: ${(await res.text()).slice(0, 200)}`);
  const t = await res.text();
  return t ? JSON.parse(t) : null;
}

const fromRow = (r: any): Texter => ({
  senderHash: r.sender_hash, chatId: r.chat_id, diaryId: r.diary_id, linked: r.linked,
  consentAt: r.consent_at, stoppedAt: r.stopped_at, triggers: r.triggers ?? [], remindHour: r.remind_hour ?? null,
  reviewAskedAt: r.review_asked_at ?? null, reviewWaitUntil: r.review_wait_until ?? null,
});

export async function getTexter(senderHash: string): Promise<Texter | null> {
  const rows = await rest(`texters?sender_hash=eq.${encodeURIComponent(senderHash)}&select=*`);
  return rows?.[0] ? fromRow(rows[0]) : null;
}

/** First event wins; returns false if this webhook event was already handled. */
export async function claimEvent(eventId: string): Promise<boolean> {
  const rows = await rest('text_events?on_conflict=event_id', {
    method: 'POST', body: JSON.stringify({ event_id: eventId }), prefer: 'resolution=ignore-duplicates,return=representation',
  });
  return Array.isArray(rows) && rows.length > 0;
}

export async function diaryEntries(diaryId: string, sinceDate: string): Promise<DiaryEntry[]> {
  // The database hands back at most 1000 rows a request, and six busy months can be more: read in pages.
  const PAGE = 1000;
  const rows: any[] = [];
  for (let offset = 0; offset < 10 * PAGE; offset += PAGE) {
    const page = await rest(
      `sync_rows?diary_id=eq.${diaryId}&kind=eq.entry&deleted=eq.false&data->>date=gte.${encodeURIComponent(sinceDate)}&select=uid,data&order=uid.asc&limit=${PAGE}&offset=${offset}`,
    );
    rows.push(...(page ?? []));
    if (!page || page.length < PAGE) break;
  }
  return rows
    .map((r: any) => ({ uid: r.uid, ...(r.data ?? {}) }))
    .filter((e: DiaryEntry) => typeof e.date === 'string' && e.date >= sinceDate && typeof e.ts === 'string');
}

const upsertRows = (rows: any[]) =>
  rest('sync_rows?on_conflict=diary_id,kind,uid', { method: 'POST', body: JSON.stringify(rows), prefer: 'resolution=merge-duplicates,return=minimal' });

/** Apply the brain's effects. Diary writes use the app's sync format, so a linked app pulls them. */
export async function apply(texter: Texter, effects: Effect[], extra: { chatId: string | null; tz?: string }): Promise<void> {
  const now = new Date().toISOString();
  let t = { ...texter, chatId: extra.chatId ?? texter.chatId };
  let erase = false;
  const rows: any[] = [];
  for (const e of effects) {
    if (e.type === 'texter') t = { ...t, ...e.patch };
    else if (e.type === 'erase') erase = true;
    else if (e.type === 'put') {
      const data = JSON.parse(JSON.stringify({ tile_uid: null, ...e.entry }));
      rows.push({ diary_id: t.diaryId, kind: 'entry', uid: e.uid, data, updated_at: now, deleted: false });
    } else if (e.type === 'delete') {
      rows.push({ diary_id: t.diaryId, kind: 'entry', uid: e.uid, data: {}, updated_at: now, deleted: true });
    } else if (e.type === 'link') {
      if (!t.linked) {
        // Move the texter's own diary into the app diary (same uids, newest wins).
        await rest(`sync_rows?diary_id=eq.${t.diaryId}`, { method: 'PATCH', body: JSON.stringify({ diary_id: e.diaryId, updated_at: now }), prefer: 'return=minimal' }).catch((err) => console.warn('move failed', err.message));
      }
      t = { ...t, diaryId: e.diaryId, linked: true };
      // Tell the app (through normal sync) that texting is connected, so its "Connect iMessage" card shows Connected.
      rows.push({ diary_id: e.diaryId, kind: 'setting', uid: 'texting', data: { value: { connected: true, at: now } }, updated_at: now, deleted: false });
    }
  }
  if (erase) {
    if (!t.linked) await rest(`sync_rows?diary_id=eq.${t.diaryId}`, { method: 'DELETE', prefer: 'return=minimal' });
    await rest(`texters?sender_hash=eq.${encodeURIComponent(t.senderHash)}`, { method: 'DELETE', prefer: 'return=minimal' });
    return;
  }
  if (rows.length) await upsertRows(rows);
  await rest('texters?on_conflict=sender_hash', {
    method: 'POST',
    prefer: 'resolution=merge-duplicates,return=minimal',
    body: JSON.stringify({
      sender_hash: t.senderHash, chat_id: t.chatId, diary_id: t.diaryId, linked: t.linked,
      consent_at: t.consentAt, stopped_at: t.stoppedAt, triggers: t.triggers, last_at: now,
      ...(t.remindHour !== undefined ? { remind_hour: t.remindHour } : {}), ...(extra.tz ? { tz: extra.tz } : {}),
      ...(t.reviewAskedAt !== undefined ? { review_asked_at: t.reviewAskedAt } : {}), ...(t.reviewWaitUntil !== undefined ? { review_wait_until: t.reviewWaitUntil } : {}),
    }),
  });
}

/** Invite code from the app's "Share diary" screen → diary id (code is used up). */
export async function redeemInvite(code: string): Promise<string | null> {
  const rows = await rest(`diary_invites?code=eq.${encodeURIComponent(code)}&expires_at=gt.${new Date().toISOString()}&select=diary_id`);
  const id = rows?.[0]?.diary_id ?? null;
  if (id) await rest(`diary_invites?code=eq.${encodeURIComponent(code)}`, { method: 'DELETE', prefer: 'return=minimal' });
  return id;
}

export interface TurnRow {
  who: string | null; inbound: string; outbound: string; intent: string; latency_ms: number;
  model: string | null; llm_ms: number | null; tokens_per_sec: number | null; source: 'imessage' | 'whatsapp' | 'web';
}

export async function saveTurn(t: TurnRow): Promise<void> {
  await rest('text_turns', { method: 'POST', body: JSON.stringify(t), prefer: 'return=minimal' });
}

export async function recentTurns(limit = 5, source?: string): Promise<any[]> {
  return rest(`text_turns?select=at,who,inbound,outbound,intent,latency_ms,model,llm_ms,tokens_per_sec,source${source ? `&source=eq.${source}` : ''}&order=at.desc&limit=${limit}`);
}

export async function stats(): Promise<{ texters: number; median_reply_ms: number | null }> {
  const res = await fetch(`${url()}/rest/v1/texters?select=sender_hash&consent_at=not.is.null`, {
    headers: { apikey: key(), Prefer: 'count=exact', Range: '0-0' }, signal: AbortSignal.timeout(5000),
  });
  const texters = Number(res.headers.get('content-range')?.split('/')[1] ?? 0);
  const lat: { latency_ms: number }[] = await rest('text_turns?select=latency_ms&source=eq.imessage&order=at.desc&limit=50');
  const xs = (lat ?? []).map((r) => r.latency_ms).filter((n) => typeof n === 'number').sort((a, b) => a - b);
  return { texters, median_reply_ms: xs.length ? xs[Math.floor(xs.length / 2)] : null };
}

/** Days (YYYY-MM-DD) each app diary saved something on, for diaries owned by real accounts. */
async function appActivity(): Promise<Map<string, Set<string>>> {
  // Leave out test accounts and the maker's own account (EXCLUDE_USER_IDS, comma separated, in the server env).
  const skip = new Set((process.env.EXCLUDE_USER_IDS || '').toLowerCase().split(',').map((x) => x.trim()).filter(Boolean));
  const res = await fetch(`${url()}/auth/v1/admin/users?per_page=1000`, { headers: { apikey: key(), Authorization: `Bearer ${key()}` }, signal: AbortSignal.timeout(5000) });
  const users: any[] = res.ok ? ((await res.json()).users ?? []) : [];
  const real = new Set(users.filter((u) => { const e = String(u.email || '').toLowerCase(); return e && !e.endsWith('.test') && !skip.has(String(u.id)); }).map((u) => u.id));
  const diaries: { id: string; owner: string }[] = await rest('diaries?select=id,owner');
  const mine = new Set((diaries ?? []).filter((d) => real.has(d.owner)).map((d) => d.id));
  const days = new Map<string, Set<string>>();
  if (!mine.size) return days;
  const rows: { diary_id: string; updated_at: string }[] = await rest(`sync_rows?select=diary_id,updated_at&diary_id=in.(${[...mine].join(',')})&order=updated_at.asc&limit=50000`);
  for (const r of rows ?? []) (days.get(r.diary_id) ?? days.set(r.diary_id, new Set()).get(r.diary_id)!).add(r.updated_at.slice(0, 10));
  return days;
}

/**
 * Who comes back, across texts (iMessage, WhatsApp) and the app: texters by hashed sender (the web tester
 * is left out), app users by their diary. Aggregates only; nobody's words or ids leave this function.
 */
export async function retention(): Promise<{ people: number; total: number; returning: number; active7: number; reminders: number; texters: number; appUsers: number }> {
  const rows: { who: string; at: string; source: 'imessage' | 'whatsapp' }[] = await rest('text_turns?select=who,at,source&source=in.(imessage,whatsapp)&order=at.asc&limit=20000');
  const byWho = new Map<string, Set<string>>();
  const channel = new Map<string, 'imessage' | 'whatsapp'>();
  for (const r of rows ?? []) {
    if (!r.who) continue;
    (byWho.get(r.who) ?? byWho.set(r.who, new Set()).get(r.who)!).add(r.at.slice(0, 10));
    if (!channel.has(r.who)) channel.set(r.who, r.source);
  }
  const app = await appActivity().catch(() => new Map<string, Set<string>>());
  // Keep the all-time list up to date (new people only), then count it.
  await notePeople([...[...channel].map(([k, c]) => ({ key: k, channel: c })), ...[...app.keys()].map((d) => ({ key: appKey(d), channel: 'app' as const }))]).catch((e) => console.warn('notePeople', e.message));
  const total = await totalEver().catch(() => 0);
  const everyone = [...byWho.values(), ...app.values()];
  const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
  const rem = await rest('texters?select=sender_hash&remind_hour=not.is.null&stopped_at=is.null');
  return {
    people: everyone.length,
    total: Math.max(total, everyone.length),
    returning: everyone.filter((d) => d.size >= 2).length,
    active7: everyone.filter((d) => [...d].some((x) => x >= weekAgo)).length,
    reminders: (rem ?? []).length,
    texters: byWho.size,
    appUsers: app.size,
  };
}

/** Remember that someone has used HistaLog (first time only), for the all-time count. */
export async function notePeople(rows: { key: string; channel: 'imessage' | 'whatsapp' | 'app' }[]): Promise<void> {
  if (!rows.length) return;
  await rest('people_seen?on_conflict=key', { method: 'POST', body: JSON.stringify(rows), prefer: 'resolution=ignore-duplicates,return=minimal' });
}

/** Everyone who has ever used it, including people who have since deleted their data. */
async function totalEver(): Promise<number> {
  const res = await fetch(`${url()}/rest/v1/people_seen?select=id`, { headers: { apikey: key(), Authorization: `Bearer ${key()}`, Prefer: 'count=exact', Range: '0-0' }, signal: AbortSignal.timeout(5000) });
  return Number(res.headers.get('content-range')?.split('/')[1] ?? 0);
}

const appKey = (diaryId: string) => `a_${createHash('sha256').update(`diary:${diaryId}`).digest('hex').slice(0, 16)}`;

/** Texters who asked for a check-in and haven't paused. */
export async function remindable(): Promise<(Texter & { tz: string | null; lastNudge: string | null })[]> {
  const rows = await rest('texters?remind_hour=not.is.null&consent_at=not.is.null&stopped_at=is.null&chat_id=not.is.null&select=*');
  return (rows ?? []).map((r: any) => ({ ...fromRow(r), tz: r.tz ?? null, lastNudge: r.last_nudge ?? null }));
}

export async function markNudged(senderHash: string, date: string): Promise<void> {
  await rest(`texters?sender_hash=eq.${encodeURIComponent(senderHash)}`, { method: 'PATCH', body: JSON.stringify({ last_nudge: date }), prefer: 'return=minimal' });
}

/** DELETE by text: also erase this person's usage rows and reviews (tagged with their hashed id), so nothing stays linked to them. */
export async function eraseTrail(who: string): Promise<void> {
  const w = encodeURIComponent(who);
  await Promise.all([
    rest(`text_turns?who=eq.${w}`, { method: 'DELETE', prefer: 'return=minimal' }),
    rest(`reviews?who=eq.${w}`, { method: 'DELETE', prefer: 'return=minimal' }),
    // Still counted in "everyone who has used it", but no longer linked to them.
    rest(`people_seen?key=eq.${w}`, { method: 'PATCH', body: JSON.stringify({ key: null }), prefer: 'return=minimal' }),
  ]);
}

export interface ReviewRow { source: 'imessage' | 'whatsapp' | 'web' | 'site' | 'app'; who: string | null; rating: number | null; body: string; show: boolean; kind?: 'fix' | 'idea' | 'love' | null }

/** Saves a review and hands back its row (id included), for the feedback agent. */
export async function saveReview(r: ReviewRow): Promise<{ id: number; source: string; rating: number | null; body: string; show: boolean; kind: string | null }> {
  const rows = await rest('reviews', { method: 'POST', body: JSON.stringify(r), prefer: 'return=representation' });
  return rows[0];
}

/** Count, average stars, by channel, and the newest few that people agreed to have quoted. */
export async function reviewStats(): Promise<{ count: number; avg: number | null; bySource: Record<string, number>; quotes: { rating: number | null; body: string; source: string; at: string }[] }> {
  const rows: any[] = (await rest('reviews?select=at,source,rating,body,show&order=at.desc&limit=1000')) ?? [];
  const rated = rows.filter((r) => r.rating != null);
  const bySource: Record<string, number> = {};
  for (const r of rows) bySource[r.source] = (bySource[r.source] ?? 0) + 1;
  return {
    count: rows.length,
    avg: rated.length ? Math.round((rated.reduce((a, r) => a + r.rating, 0) / rated.length) * 10) / 10 : null,
    bySource,
    quotes: rows.filter((r) => r.show).slice(0, 6).map((r) => ({ rating: r.rating, body: String(r.body).replace(/\b(ok to (share|quote)|you can (share|quote))\b[.!]?/gi, '').trim().replace(/[\s,;:–-]+$/, ''), source: r.source, at: r.at })),
  };
}
