/**
 * Opt-in evening check-in (REMIND ON). Once a day at the texter's chosen local hour:
 * a short nudge if today is thin, and on Sundays a one-message summary of the week.
 */
import { bucketFor, bucketLine, type DiaryEntry } from './brain.js';
import { analyze } from './engine/analyze.js';
import { tablePriors } from './engine/priors.js';
import { addDays, localDate, localMinute } from './time.js';

const OFF = 'Text REMIND OFF to stop these.';
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Is it this texter's hour, and not yet nudged today? */
export function due(remindHour: number | null | undefined, lastNudge: string | null, now: Date, tz: string): boolean {
  if (remindHour === null || remindHour === undefined) return false;
  return Math.floor(localMinute(now, tz) / 60) === remindHour && lastNudge !== localDate(now, tz);
}

/** The message to send, or null when a nudge would only be noise (they logged in the last two hours). */
export function checkinMessage(entries: DiaryEntry[], now: Date, tz: string): string | null {
  const today = localDate(now, tz);
  const sunday = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short' }).format(now) === 'Sun';
  if (sunday) return weekly(entries, today);
  const recent = entries.some((e) => now.getTime() - Date.parse(e.ts) < 2 * 3600e3 && e.data?.via === 'text');
  if (recent) return null;
  const meals = entries.filter((e) => e.date === today && e.kind === 'meal');
  const symptoms = entries.filter((e) => e.date === today && e.kind === 'symptom');
  if (!meals.length && !symptoms.length) {
    return `🌙 Evening check-in: what did you eat today, and how did you feel? Just reply like normal, e.g. “toast for breakfast, chicken salad for lunch, a bit itchy 3”.\n${OFF}`;
  }
  const bits = [`🌙 Today so far: ${plural(meals.length, 'meal')}${symptoms.length ? `, ${plural(symptoms.length, 'symptom')}` : ''}.`, bucketLine(bucketFor(entries, today))];
  bits.push(symptoms.length ? 'Anything else you ate or felt?' : 'Anything else you ate, or any symptoms? Even “no symptoms” helps me tell safe foods apart.');
  return `${bits.join('\n')}\n${OFF}`;
}

function weekly(entries: DiaryEntry[], today: string): string {
  const from = addDays(today, -6);
  const week = entries.filter((e) => e.date >= from && e.date <= today);
  const meals = week.filter((e) => e.kind === 'meal');
  const flares = week.filter((e) => e.kind === 'symptom' && (e.value ?? 0) >= 4);
  const days = new Set(week.map((e) => e.date)).size;
  if (!meals.length) return `🗓️ Your week: nothing logged. No pressure. A text a day is enough for patterns to show. What did you have today?\n${OFF}`;
  const lines = [`🗓️ Your week: ${plural(meals.length, 'meal')} over ${plural(days, 'day')}, ${plural(flares.length, 'flare')}.`];
  let worst = from, wb = -1;
  for (let d = from; d <= today; d = addDays(d, 1)) { const b = bucketFor(entries, d); if (b > wb) { wb = b; worst = d; } }
  if (wb >= 8) lines.push(`Fullest bucket: ${new Date(worst + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long' })} (${Math.min(10, Math.round(wb))} of 10).`);
  const allMeals = entries.filter((e) => e.kind === 'meal').length;
  const allFlares = entries.filter((e) => e.kind === 'symptom' && (e.value ?? 0) >= 4).length;
  if (allMeals >= 20 && allFlares >= 3) {
    const a = analyze(entries as any, { today, priors: tablePriors() });
    lines.push(...a.headline.slice(0, 2).map((h) => `• ${h}`));
  } else {
    lines.push(`Patterns need about 20 meals and 3 flares; you’re at ${allMeals} and ${allFlares}.`);
  }
  lines.push('Text “my chart” to see your food timeline.', OFF);
  return lines.join('\n');
}
