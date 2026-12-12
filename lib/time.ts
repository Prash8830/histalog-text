/** Local date/time helpers. Texters are placed in a time zone from their country code. */

const TZ_BY_PREFIX: [string, string][] = [
  ['+44', 'Europe/London'], ['+353', 'Europe/Dublin'], ['+91', 'Asia/Kolkata'],
  ['+49', 'Europe/Berlin'], ['+33', 'Europe/Paris'], ['+34', 'Europe/Madrid'], ['+39', 'Europe/Rome'],
  ['+31', 'Europe/Amsterdam'], ['+32', 'Europe/Brussels'], ['+41', 'Europe/Zurich'], ['+43', 'Europe/Vienna'],
  ['+45', 'Europe/Copenhagen'], ['+46', 'Europe/Stockholm'], ['+47', 'Europe/Oslo'], ['+48', 'Europe/Warsaw'],
  ['+351', 'Europe/Lisbon'], ['+61', 'Australia/Sydney'], ['+64', 'Pacific/Auckland'], ['+65', 'Asia/Singapore'],
  ['+971', 'Asia/Dubai'], ['+81', 'Asia/Tokyo'], ['+1', 'America/Los_Angeles'],
];

export function tzFor(handle: string): string {
  const h = handle.replace(/[^\d+]/g, '');
  if (!h.startsWith('+')) return 'Europe/London';
  return TZ_BY_PREFIX.filter(([p]) => h.startsWith(p)).sort((a, b) => b[0].length - a[0].length)[0]?.[1] ?? 'Europe/London';
}

function parts(d: Date, tz: string) {
  const f = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const o = Object.fromEntries(f.formatToParts(d).map((p) => [p.type, p.value]));
  return { date: `${o.year}-${o.month}-${o.day}`, minute: Number(o.hour) * 60 + Number(o.minute) };
}

/** YYYY-MM-DD in the texter's zone. */
export const localDate = (d: Date, tz: string) => parts(d, tz).date;
/** Minutes after local midnight. */
export const localMinute = (d: Date, tz: string) => parts(d, tz).minute;

/** "1:05pm" */
export function clock(d: Date, tz: string): string {
  const m = localMinute(d, tz);
  const h = Math.floor(m / 60);
  const mm = String(m % 60).padStart(2, '0');
  return `${h % 12 || 12}:${mm}${h < 12 ? 'am' : 'pm'}`;
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "1h 40m" */
export function gap(ms: number): string {
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`;
}
