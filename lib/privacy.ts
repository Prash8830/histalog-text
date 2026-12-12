import { createHmac } from 'node:crypto';

const PROJECT = process.env.MS_PROJECT_ID || 'histalog-dc8491';

/** Stable private id for a phone/email handle. Raw handles never leave this server or reach the database. */
export function senderHash(handle: string): string {
  const k = process.env.SENDER_SALT || process.env.MS_INGEST_KEY || 'dev-salt';
  return createHmac('sha256', k).update(`histalog:sender:${handle.trim()}`).digest('hex');
}

/** Event user counter (Merry Shipmas): HMAC-hashed sender, real inbound texts only. */
export function trackShipmasUser(sender: string): Promise<void> {
  const key = (process.env.MS_INGEST_KEY || '').trim();
  const raw = String(sender || '').trim();
  if (!raw || !key) return Promise.resolve();
  const digest = createHmac('sha256', key).update(`${PROJECT}:linq:${raw}`).digest('hex');
  return fetch('https://app.merryshipmas.com/api/v1/public/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-MS-Ingest-Key': key },
    body: JSON.stringify({ project_id: PROJECT, channel: 'linq', hashed_person_id: `u_${digest.slice(0, 24)}` }),
    signal: AbortSignal.timeout(3000),
    redirect: 'error',
  }).then(() => {}, () => {});
}

/** Scrub anything personal before a turn is stored for the public mirror. */
export function redact(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/https?:\/\/\S+/g, '[link]')
    .replace(/\+?\d[\d\s().-]{6,}\d/g, '[number]')
    .replace(/\b(link\s*:?\s*)[a-z0-9-]{6,12}\b/gi, '$1[code]')
    .replace(/\b(my name is|call me)\s+\S+/gi, '$1 [name]')
    .slice(0, 700);
}
