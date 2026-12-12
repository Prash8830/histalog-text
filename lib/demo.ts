import type { DiaryEntry, Texter } from './brain.js';
import { addDays, localDate } from './time.js';

/** A sample week for the public /api/brain playground, so "how's today?" and "my triggers" have something to show. */
export function demoDiary(now: Date, tz: string): { texter: Texter; entries: DiaryEntry[] } {
  const today = localDate(now, tz);
  // Builds an ISO time for a local wall-clock time (close enough for a demo: uses the zone's current offset).
  const offsetMin = (() => {
    const d = new Date(now.toLocaleString('en-US', { timeZone: tz }));
    return Math.round((d.getTime() - new Date(now.toLocaleString('en-US', { timeZone: 'UTC' })).getTime()) / 60000);
  })();
  const at = (daysAgo: number, hhmm: string) => {
    const date = addDays(today, -daysAgo);
    const [h, m] = hhmm.split(':').map(Number);
    const ms = Date.parse(`${date}T00:00:00Z`) + (h * 60 + m - offsetMin) * 60000;
    return { date, ts: new Date(Math.min(ms, now.getTime() - 60000)).toISOString() };
  };
  let n = 0;
  const meal = (d: number, t: string, name: string, ingredients: string[], type: string): DiaryEntry => ({
    uid: `demo:${n++}`, kind: 'meal', ...at(d, t), value: null, data: { label: name, name, ingredients, meal: type, via: 'text' },
  });
  const sym = (d: number, t: string, label: string, sev: number): DiaryEntry => ({
    uid: `demo:${n++}`, kind: 'symptom', ...at(d, t), value: sev, data: { label, severity: sev, areas: [], context: [], via: 'text' },
  });
  const entries = [
    meal(4, '08:00', 'Porridge with apple', ['oat', 'milk', 'apple'], 'breakfast'),
    meal(4, '13:00', 'Chicken and rice', ['fresh chicken', 'rice', 'courgette'], 'lunch'),
    meal(3, '08:10', 'Porridge with blueberries', ['oat', 'milk', 'blueberries'], 'breakfast'),
    meal(3, '19:00', 'Spaghetti bolognese', ['tomato', 'beef', 'pasta', 'parmesan'], 'dinner'),
    sym(3, '21:30', 'Headache', 5),
    meal(2, '08:05', 'Porridge with apple', ['oat', 'milk', 'apple'], 'breakfast'),
    meal(2, '12:45', 'Leftover curry', ['tomato', 'curry powder', 'leftover', 'rice'], 'lunch'),
    sym(2, '15:00', 'Itching', 6),
    meal(1, '08:15', 'Porridge with blueberries', ['oat', 'milk', 'blueberries'], 'breakfast'),
    meal(1, '13:00', 'Pizza', ['tomato', 'aged cheese', 'bread'], 'lunch'),
    sym(1, '15:30', 'Flushing', 6),
    meal(0, '08:00', 'Porridge with apple', ['oat', 'milk', 'apple'], 'breakfast'),
  ].filter((e) => Date.parse(e.ts) < now.getTime());
  return {
    texter: { senderHash: 'demo', chatId: null, diaryId: 'demo', linked: false, consentAt: now.toISOString(), stoppedAt: null, triggers: [] },
    entries,
  };
}
