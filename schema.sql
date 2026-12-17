create table if not exists public.texters (
  sender_hash text primary key,
  chat_id     text,
  diary_id    uuid not null default gen_random_uuid(),
  linked      boolean not null default false,
  consent_at  timestamptz,
  stopped_at  timestamptz,
  triggers    text[] not null default '{}',
  created_at  timestamptz not null default now(),
  last_at     timestamptz not null default now()
);
create table if not exists public.text_turns (
  id          bigserial primary key,
  at          timestamptz not null default now(),
  who         text not null,
  inbound     text not null,
  outbound    text not null,
  intent      text,
  latency_ms  int,
  model       text,
  llm_ms      int,
  tokens_per_sec numeric,
  source      text not null default 'imessage'
);
create index if not exists text_turns_at on public.text_turns (at desc);
create table if not exists public.text_events (
  event_id text primary key,
  at timestamptz not null default now()
);
alter table public.texters enable row level security;
alter table public.text_turns enable row level security;
alter table public.text_events enable row level security;

-- Opt-in evening check-in (REMIND ON): local hour to nudge, texter's time zone, last day nudged.
alter table public.texters add column if not exists remind_hour smallint check (remind_hour between 0 and 23);
alter table public.texters add column if not exists tz text;
alter table public.texters add column if not exists last_nudge date;

-- Hourly check-in run (Vercel Hobby allows only daily crons). <CRON_SECRET> is the value in .env.local / Vercel.
-- create extension if not exists pg_cron; create extension if not exists pg_net;
-- select cron.schedule('histalog-checkin', '0 * * * *', $$ select net.http_get(url := 'https://histalog-text.vercel.app/api/cron/checkin', headers := jsonb_build_object('Authorization', 'Bearer <CRON_SECRET>')) $$);

-- Reviews of HistaLog from any channel: REVIEW by iMessage / WhatsApp / web tester, the website form, the app.
-- who: hashed sender (u_xxxxxx) or a random browser/app id, never a phone number. show: the person agreed to have it quoted.
create table if not exists public.reviews (
  id      bigserial primary key,
  at      timestamptz not null default now(),
  source  text not null check (source in ('imessage', 'whatsapp', 'web', 'site', 'app')),
  who     text,
  rating  smallint check (rating between 1 and 5),
  body    text not null check (char_length(body) between 3 and 1000),
  show    boolean not null default false
);
create index if not exists reviews_at on public.reviews (at desc);
alter table public.reviews enable row level security;
grant select, insert, delete on public.reviews to service_role;
grant usage, select on sequence public.reviews_id_seq to service_role;

-- Review type, the AI reviewer's notes, when it was emailed; texting review nudge and "reply with your review" window.
alter table public.reviews add column if not exists kind text check (kind in ('fix','idea','love'));
alter table public.reviews add column if not exists ai jsonb;
alter table public.reviews add column if not exists emailed_at timestamptz;
grant update on public.reviews to service_role;
alter table public.texters add column if not exists review_asked_at timestamptz;
alter table public.texters add column if not exists review_wait_until timestamptz;

-- Everyone who has ever used HistaLog, kept for the all-time count. When someone deletes their account or
-- texts DELETE, their key is set to null: the row stays (so the total doesn't drop) but links to no one.
create table if not exists public.people_seen (
  id bigserial primary key,
  key text unique,
  channel text not null check (channel in ('imessage','whatsapp','app')),
  first_at timestamptz not null default now()
);
alter table public.people_seen enable row level security;
grant select, insert, update on public.people_seen to service_role;
grant usage, select on sequence public.people_seen_id_seq to service_role;

-- 👍 / 👎 on AI answers. No name, number or id: only the vote, reasons, comment and the scrubbed question/answer.
create table if not exists public.ai_feedback (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  vote text not null check (vote in ('up', 'down')),
  reasons text[] not null default '{}',
  comment text,
  question text not null,
  answer text not null,
  source text not null default 'app',
  topic text
);
alter table public.ai_feedback enable row level security;
grant select, insert on public.ai_feedback to service_role;
grant usage, select on sequence public.ai_feedback_id_seq to service_role;
