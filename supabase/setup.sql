-- FIT&VIBE: database setup for Supabase.
-- Paste this whole file into Supabase > SQL Editor > New query, then press Run.
-- Safe to run more than once.

-- ============ tables ============
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text,
  username    text unique,
  full_name   text not null default '',
  phone       text,
  role        text not null default 'client' check (role in ('client','coach')),
  settings    jsonb not null default '{}'::jsonb,
  fstats      jsonb not null default '{"counts":{},"last":{}}'::jsonb,
  saved       jsonb not null default '[]'::jsonb,
  coach_note  text not null default '',
  joined      timestamptz not null default now(),
  updated     timestamptz not null default now()
);

create table if not exists public.days (
  user_id   uuid not null references public.profiles(id) on delete cascade,
  date      date not null,
  meals     jsonb not null default '[]'::jsonb,
  workouts  jsonb not null default '[]'::jsonb,
  water     int  not null default 0,
  updated   timestamptz not null default now(),
  primary key (user_id, date)
);
create index if not exists days_date_idx on public.days(date);

create table if not exists public.weighins (
  user_id   uuid not null references public.profiles(id) on delete cascade,
  date      date not null,
  data      jsonb not null default '{}'::jsonb,
  updated   timestamptz not null default now(),
  primary key (user_id, date)
);

-- ============ helpers ============
create or replace function public.is_coach() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'coach');
$$;

-- New sign-up -> profile row. The very first account becomes the coach.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, username, full_name, phone, role)
  values (
    new.id,
    new.email,
    nullif(lower(trim(new.raw_user_meta_data->>'username')), ''),
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    nullif(trim(new.raw_user_meta_data->>'phone'), ''),
    case when exists (select 1 from public.profiles where role = 'coach') then 'client' else 'coach' end
  );
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Clients cannot change their own role or the coach's message.
create or replace function public.guard_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.id := old.id;
  new.email := old.email;
  new.joined := old.joined;
  if not public.is_coach() then
    new.role := old.role;
    new.coach_note := old.coach_note;
  end if;
  new.updated := now();
  return new;
end $$;

drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_profile();

-- Log in with username: returns the email for a username (or the input if it is already an email).
create or replace function public.email_for_login(ident text) returns text
language sql stable security definer set search_path = public as $$
  select case when position('@' in ident) > 0 then lower(trim(ident))
              else (select email from public.profiles where username = lower(trim(ident)) limit 1) end;
$$;

create or replace function public.username_available(u text) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.profiles where username = lower(trim(u)));
$$;

grant execute on function public.email_for_login(text) to anon, authenticated;
grant execute on function public.username_available(text) to anon, authenticated;
grant execute on function public.is_coach() to authenticated;

-- Table access for signed-in users (row level security below decides which rows).
grant usage on schema public to anon, authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.days to authenticated;
grant select, insert, update, delete on public.weighins to authenticated;

-- ============ row level security ============
alter table public.profiles enable row level security;
alter table public.days     enable row level security;
alter table public.weighins enable row level security;

drop policy if exists "profiles read"   on public.profiles;
drop policy if exists "profiles update" on public.profiles;
create policy "profiles read"   on public.profiles for select to authenticated using (id = auth.uid() or public.is_coach());
create policy "profiles update" on public.profiles for update to authenticated using (id = auth.uid() or public.is_coach()) with check (id = auth.uid() or public.is_coach());

drop policy if exists "days read"  on public.days;
drop policy if exists "days write" on public.days;
create policy "days read"  on public.days for select to authenticated using (user_id = auth.uid() or public.is_coach());
create policy "days write" on public.days for all    to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "weighins read"  on public.weighins;
drop policy if exists "weighins write" on public.weighins;
create policy "weighins read"  on public.weighins for select to authenticated using (user_id = auth.uid() or public.is_coach());
create policy "weighins write" on public.weighins for all    to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ============ photo storage (private) ============
insert into storage.buckets (id, name, public) values ('photos', 'photos', false)
on conflict (id) do nothing;

drop policy if exists "photos read"   on storage.objects;
drop policy if exists "photos insert" on storage.objects;
drop policy if exists "photos delete" on storage.objects;
create policy "photos read" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_coach()));
create policy "photos insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "photos delete" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
