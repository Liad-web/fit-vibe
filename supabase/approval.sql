-- FIT&VIBE update: new sign-ups wait for the coach's approval. Safe to run more than once.
create extension if not exists pg_net;
alter table public.profiles add column if not exists first_name text not null default '';
alter table public.profiles add column if not exists last_name  text not null default '';
-- Everyone already registered is approved; from now on new sign-ups start as pending.
alter table public.profiles add column if not exists status     text not null default 'approved';
alter table public.profiles alter column status set default 'pending';
alter table public.profiles drop constraint if exists profiles_status_check;
alter table public.profiles add constraint profiles_status_check check (status in ('pending','approved','rejected'));
update public.profiles set status = 'approved' where role = 'coach';

create table if not exists public.app_config (key text primary key, value text not null);
alter table public.app_config enable row level security;
grant select on public.app_config to authenticated;
drop policy if exists "config coach read" on public.app_config;
create policy "config coach read" on public.app_config for select to authenticated using (public.is_coach());
insert into public.app_config (key, value) values ('ntfy_topic', 'fitvibe-f93508c58fe8d7f1') on conflict (key) do nothing;

create or replace function public.is_approved() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and (status = 'approved' or role = 'coach'));
$$;
grant execute on function public.is_approved() to authenticated;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  is_first boolean := not exists (select 1 from public.profiles where role = 'coach');
  fn text := trim(coalesce(new.raw_user_meta_data->>'first_name', ''));
  ln text := trim(coalesce(new.raw_user_meta_data->>'last_name', ''));
  topic text;
begin
  insert into public.profiles (id, email, username, first_name, last_name, full_name, phone, role, status)
  values (new.id, new.email,
    nullif(lower(trim(new.raw_user_meta_data->>'username')), ''),
    fn, ln,
    coalesce(nullif(trim(fn || ' ' || ln), ''), new.raw_user_meta_data->>'full_name', ''),
    nullif(trim(new.raw_user_meta_data->>'phone'), ''),
    case when is_first then 'coach' else 'client' end,
    case when is_first then 'approved' else 'pending' end);
  if not is_first then
    begin
      select value into topic from public.app_config where key = 'ntfy_topic';
      if topic is not null and topic <> '' then
        perform net.http_post(
          url := 'https://ntfy.sh/',
          body := jsonb_build_object('topic', topic, 'title', 'FIT&VIBE: בקשת הרשמה חדשה',
            'message', 'מישהו חדש נרשם ומחכה לאישור שלך. לחץ כדי לפתוח את האפליקציה.',
            'click', 'https://liad-web.github.io/fit-vibe/', 'tags', jsonb_build_array('bell'), 'priority', 4));
      end if;
    exception when others then null;  -- a failed alert must never block a sign-up
    end;
  end if;
  return new;
end $$;

create or replace function public.guard_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.id := old.id; new.email := old.email; new.joined := old.joined;
  if not public.is_coach() then
    new.role := old.role; new.coach_note := old.coach_note; new.status := old.status;
  end if;
  new.updated := now();
  return new;
end $$;

drop policy if exists "days write" on public.days;
create policy "days write" on public.days for all to authenticated
  using (user_id = auth.uid() and public.is_approved()) with check (user_id = auth.uid() and public.is_approved());
drop policy if exists "weighins write" on public.weighins;
create policy "weighins write" on public.weighins for all to authenticated
  using (user_id = auth.uid() and public.is_approved()) with check (user_id = auth.uid() and public.is_approved());
drop policy if exists "photos insert" on storage.objects;
create policy "photos insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text and public.is_approved());

