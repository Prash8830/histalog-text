# HistaLog by text

> 🎄 **HistaLog is in the Merry Shipmas People's Choice vote until Fri 25 Dec, 03:00 UTC.** If it's useful to you, [vote here](https://app.merryshipmas.com/v/histalog-dc8491) (30 seconds, email code) · [live standings](https://histalog-text.vercel.app/standings.html)

**Your histamine diary is one text away.** Text what you eat and how you feel to HistaLog in iMessage (or WhatsApp, in beta). It logs it, scores your daily histamine "bucket", answers "can I have…?", and finds the foods that keep coming before your flares. No app, no login.

- **Text START:** [`sms:+13102701048?&body=START`](sms:+13102701048?&body=START)
- **Companion page:** https://histalog-text.vercel.app
- Built for the Merry Shipmas hackathon: Linq *One Text Away* (iMessage + WhatsApp) + Nebius Token Factory (open models).
- The full app (diary, insights, food guide, chat) is at https://histalog.vercel.app and shares the same diary: text `LINK` + your code.

## How a text flows

```
iMessage / WhatsApp ──► Linq ──► POST /api/linq · /api/whatsapp  (Standard Webhooks check, 300 s window, dedupe by event id, 200 at once)
                          │
                          ├─ typing indicator + read receipt
                          ├─ Nebius Token Factory: message → JSON (meals, ingredients, symptoms, questions)
                          │     gpt-oss-120b, hedged with DeepSeek V4.1 Flash after 1.8 s; pattern rules if both fail
                          ├─ histamine rules (same table as the HistaLog app) + your own diary → reply
                          ├─ Supabase: entries written in the app's sync format (LINK + code merges into the app)
                          └─ Linq: reply into the same chat   (about 1–3 s end to end)
```

The model only *reads* the message. Verdicts, bucket scores and trigger stats come from deterministic code over the person's own logs, so answers are consistent and explainable.

## What you can text

| Text | What happens |
| --- | --- |
| `START` | Consent + welcome. Nothing is stored before it. |
| "leftover chilli for dinner" | Logs the meal with its ingredients, flags high-histamine ones, updates today's bucket |
| "itchy 6/10" | Logs the symptom, points to the likely meal in the 6 h before, and what your diary says about it |
| "can I have prawns?" | Verdict, your own history with it, today's bucket, a gentler swap |
| "how's today?" / "my triggers" | Day summary / foods most often followed by a flare, and foods that look safe |
| "I react to cashews" | Remembered; warned about from then on |
| `UNDO`, a bare number | Remove last log / change the last symptom's score |
| `LINK ABCD2345` | Syncs into the HistaLog app diary (invite code from Settings → Account → Invite someone) |
| `REMIND ON` / `REMIND OFF`, “remind me at 9pm” | Evening check-in (only if you haven't logged) + Sunday summary |
| “my chart”, menu list | Private 7-day link to your food timeline / dishes ranked gentlest first |
| `STOP`, `DELETE` | Pause / erase the diary and the sender hash |

## Endpoints

| Route | |
| --- | --- |
| `GET /` | Companion page: one-tap START button, QR, playground, live mirror |
| `GET /api/health` | 200 + config check |
| `POST /api/linq` | Linq webhook (`message.received`) |
| `POST /api/brain` | `{"text":"had pizza", "session": …}` → the same brain on a sample diary; send back the returned `session` and the diary builds up across messages. Nothing stored server-side |
| `GET /api/turns` | Last 5 turns (kind of message and timing only, never the words), the live Nebius badge (model, latency, tok/s), median reply time, and aggregate retention: people texting, came back on another day, active in 7 days, evening check-ins on |
| `GET /api/report?demo=1` | Example food timeline; `?t=` private link from “my chart” |
| `GET /api/cron/checkin` | Hourly (Supabase pg_cron): opt-in evening check-in and Sunday weekly summary |

## Built with its testers

Shipped live on day one (12 Dec) and changed after every round of tester notes: “5 out of 10” instead of “5/10” (read like a date), mild words log as mild, one reply per text, the bucket explained, a web tester that keeps its diary, a jump button for computer visitors. The dated list is on the companion page.

## Privacy

- Phone numbers are never stored: only an HMAC-SHA256 of the handle. The event user counter gets a separate HMAC (`u_<24 hex>`).
- What people text is never stored or shown: the mirror and stored turns keep only the kind of message and timing.
- Supabase tables have row-level security on with no public policies; only this server's secret key can read them.
- Not medical advice. Emergency words (throat swelling, can't breathe…) get an urgent-care message first.

## Run it

```bash
npm install
cp .env.example .env   # fill in
npm test               # brain, parser, signature, redaction tests
npx vercel dev
```

Tables: `texters`, `text_turns`, `text_events` (see `schema.sql`) plus the HistaLog app's `sync_rows`.

MIT licensed.
