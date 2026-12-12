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
