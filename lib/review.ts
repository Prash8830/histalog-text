/** Reviews of HistaLog, the same on every channel: "REVIEW 5 so easy to log" by text, or the form on the site and in the app. */

export interface Review { rating: number | null; body: string }

const STARS = /^(★{1,5})/;

/** Pull an optional 1–5 rating off the front: "5", "5/5", "4 stars", "★★★★". */
export function splitRating(raw: string): Review {
  let s = raw.trim();
  let rating: number | null = null;
  const star = s.match(STARS);
  if (star) { rating = star[1].length; s = s.slice(star[1].length); }
  else {
    const m = s.match(/^([1-5])(?:\s*(?:\/\s*5|out of 5|stars?|⭐+))?(?=$|[\s,.:;!\-–—])/i);
    if (m) { rating = Number(m[1]); s = s.slice(m[0].length); }
  }
  s = s.replace(/^[\s,.:;!\-–—]+/, '').trim();
  return { rating, body: s.slice(0, 1000) };
}

/** "review …", "feedback: …", "rate 5 …" as a text. Returns null when it isn't a review; body '' means "review" on its own. */
export function readReviewText(text: string): Review | null {
  const m = text.trim().match(/^(?:review|feedback|rate|rating)\b[\s:,.-]*([\s\S]*)$/i);
  if (!m) return null;
  return splitRating(m[1]);
}

export const REVIEW_ASK = '⭐ I’d love your review! Text REVIEW, a score from 1 to 5, then a few words, e.g. “REVIEW 5 so easy to log, wish it had recipes”. What you write is saved without your number, and only quoted if you say “ok to share”.';

export function thanks(r: Review): string {
  return `🙏 Thank you${r.rating ? ` for the ${r.rating}/5` : ''}! Your review is saved and we read every one. ${/ok to (share|quote)|you can (share|quote)/i.test(r.body) ? 'We may quote it, without your name or number.' : 'It stays private; add “ok to share” in a new review if we can quote it.'}`;
}
