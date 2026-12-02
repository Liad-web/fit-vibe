-- FIT&VIBE: smart reminders (web push). Safe to run more than once. No secrets in here.
create extension if not exists pg_net;
create extension if not exists pg_cron;

create table if not exists public.push_subs (
  endpoint  text primary key,
  user_id   uuid not null references public.profiles(id) on delete cascade,
  p256dh    text not null,
  auth      text not null,
  created   timestamptz not null default now()
);
alter table public.push_subs enable row level security;
grant select, insert, update, delete on public.push_subs to authenticated;
drop policy if exists "push own" on public.push_subs;
create policy "push own" on public.push_subs for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create table if not exists public.push_log (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day     date not null,
  kind    text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, day, kind)
);
alter table public.push_log enable row level security;

-- Server-only settings (the reminder function fills in its own keys on first run). Nobody can read this from the app.
create table if not exists public.private_config (key text primary key, value text not null);
alter table public.private_config enable row level security;
revoke all on public.private_config from anon, authenticated;

-- The reminder function runs as service_role; this project does not grant tables automatically.
grant all on public.private_config, public.push_subs, public.push_log to service_role;
grant select on public.profiles, public.days, public.weighins to service_role;

-- The app asks for the public key so the phone can subscribe.
create or replace function public.vapid_public_key() returns text
language sql stable security definer set search_path = public as $$
  select value from public.private_config where key = 'vapid_public';
$$;
grant execute on function public.vapid_public_key() to authenticated;

-- Run the reminder check every 15 minutes.
select cron.unschedule('fitvibe-reminders') where exists (select 1 from cron.job where jobname = 'fitvibe-reminders');
select cron.schedule('fitvibe-reminders', '*/15 * * * *', $$
  select net.http_post(
    url := 'https://eeitkqwwasskbmwoaekh.supabase.co/functions/v1/push-reminders',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := '{}'::jsonb);
$$);
