-- FIT&VIBE update: several coaches, the coach stays close to the client. Safe to run more than once.

-- ============ who coaches whom ============
alter table public.profiles add column if not exists coach_id      uuid references public.profiles(id) on delete set null;
alter table public.profiles add column if not exists is_admin      boolean not null default false;
alter table public.profiles add column if not exists coach_info    jsonb   not null default '{}'::jsonb;  -- coach only: weekly task, group link, next meeting
alter table public.profiles add column if not exists week_task     text    not null default '';          -- a personal task for one client
alter table public.profiles add column if not exists coach_contact timestamptz;                          -- last time the coach reached out
-- The coach that exists today (the first account) is the admin, and all current clients are theirs.
update public.profiles set is_admin = true where role = 'coach' and not exists (select 1 from public.profiles where is_admin);
update public.profiles set coach_id = (select id from public.profiles where is_admin order by joined limit 1)
  where role = 'client' and coach_id is null;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'coach' and is_admin);
$$;

-- Can the signed-in user see this person? Themselves, the admin sees everyone, a coach sees their own clients.
create or replace function public.can_see(target uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select target = auth.uid()
      or public.is_admin()
      or (public.is_coach() and exists (select 1 from public.profiles where id = target and coach_id = auth.uid()));
$$;

-- Coaches to choose from at sign-up (names only).
create or replace function public.list_coaches() returns table (id uuid, name text)
language sql stable security definer set search_path = public as $$
  select id, coalesce(nullif(first_name, ''), split_part(full_name, ' ', 1)) from public.profiles
  where role = 'coach' order by is_admin desc, joined;
$$;

-- The signed-in client's coach: name, phone for WhatsApp, weekly task, group link, next meeting.
create or replace function public.my_coach() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', c.id, 'name', coalesce(nullif(c.first_name, ''), split_part(c.full_name, ' ', 1)),
                            'phone', c.phone, 'info', c.coach_info)
  from public.profiles me join public.profiles c on c.id = coalesce(me.coach_id, case when me.role = 'coach' then me.id end)
  where me.id = auth.uid();
$$;

grant execute on function public.is_admin() to authenticated;
grant execute on function public.can_see(uuid) to authenticated;
grant execute on function public.list_coaches() to anon, authenticated;
grant execute on function public.my_coach() to authenticated;

-- New sign-up: remember the chosen coach (the admin if none was chosen).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  is_first boolean := not exists (select 1 from public.profiles where role = 'coach');
  fn text := trim(coalesce(new.raw_user_meta_data->>'first_name', ''));
  ln text := trim(coalesce(new.raw_user_meta_data->>'last_name', ''));
  want text := new.raw_user_meta_data->>'coach_id';
  coach uuid;
  coach_name text;
  topic text;
begin
  if want ~ '^[0-9a-fA-F-]{36}$' then
    select id into coach from public.profiles where id = want::uuid and role = 'coach';
  end if;
  if coach is null then
    select id into coach from public.profiles where role = 'coach' order by is_admin desc, joined limit 1;
  end if;
  insert into public.profiles (id, email, username, first_name, last_name, full_name, phone, role, status, is_admin, coach_id)
  values (new.id, new.email,
    nullif(lower(trim(new.raw_user_meta_data->>'username')), ''),
    fn, ln,
    coalesce(nullif(trim(fn || ' ' || ln), ''), new.raw_user_meta_data->>'full_name', ''),
    nullif(trim(new.raw_user_meta_data->>'phone'), ''),
    case when is_first then 'coach' else 'client' end,
    case when is_first then 'approved' else 'pending' end,
    is_first,
    case when is_first then null else coach end);
  if not is_first then
    begin
      select coalesce(nullif(first_name, ''), full_name) into coach_name from public.profiles where id = coach;
      select value into topic from public.app_config where key = 'ntfy_topic';
      if topic is not null and topic <> '' then
        perform net.http_post(
          url := 'https://ntfy.sh/',
          body := jsonb_build_object('topic', topic, 'title', 'FIT&VIBE: בקשת הרשמה חדשה',
            'message', coalesce(nullif(trim(fn || ' ' || ln), ''), 'מישהו חדש') || ' נרשם/ה ומחכה לאישור' ||
                       coalesce(' (מאמן: ' || coach_name || ')', '') || '. לחץ כדי לפתוח את האפליקציה.',
            'click', 'https://liad-web.github.io/fit-vibe/', 'tags', jsonb_build_array('bell'), 'priority', 4));
      end if;
    exception when others then null;  -- a failed alert must never block a sign-up
    end;
  end if;
  return new;
end $$;

-- Clients cannot change coach fields. Coaches cannot make coaches or move clients; only the admin can.
create or replace function public.guard_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.id := old.id; new.email := old.email; new.joined := old.joined;
  if not public.is_coach() then
    new.role := old.role; new.coach_note := old.coach_note; new.status := old.status;
    new.coach_id := old.coach_id; new.is_admin := old.is_admin; new.coach_info := old.coach_info;
    new.week_task := old.week_task; new.coach_contact := old.coach_contact;
  elsif not public.is_admin() then
    new.role := old.role; new.is_admin := old.is_admin; new.coach_id := old.coach_id;
    if old.id <> auth.uid() then new.coach_info := old.coach_info; end if;
  end if;
  if new.role = 'coach' and old.role <> 'coach' then new.status := 'approved'; new.coach_id := null; end if;
  new.updated := now();
  return new;
end $$;

-- ============ who sees what ============
drop policy if exists "profiles read"   on public.profiles;
drop policy if exists "profiles update" on public.profiles;
create policy "profiles read"   on public.profiles for select to authenticated using (public.can_see(id));
create policy "profiles update" on public.profiles for update to authenticated using (public.can_see(id)) with check (public.can_see(id));

drop policy if exists "days read" on public.days;
create policy "days read" on public.days for select to authenticated using (public.can_see(user_id));
drop policy if exists "weighins read" on public.weighins;
create policy "weighins read" on public.weighins for select to authenticated using (public.can_see(user_id));

drop policy if exists "photos read" on storage.objects;
create policy "photos read" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and ((storage.foldername(name))[1] = auth.uid()::text
         or public.can_see(substring((storage.foldername(name))[1] from '^[0-9a-f-]{36}$')::uuid)));

-- ============ coach feedback: on weigh-ins and on meals ============
create table if not exists public.feedback (
  id        uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  coach_id  uuid references public.profiles(id) on delete set null default auth.uid(),
  kind      text not null check (kind in ('weigh', 'meal')),
  ref       text not null,          -- the weigh-in date, or the meal id
  ref_date  date,                   -- the day of the meal / weigh-in
  emoji     text not null default '',
  body      text not null default '',
  created   timestamptz not null default now(),
  seen      boolean not null default false,
  pushed    boolean not null default false
);
create index if not exists feedback_client_idx on public.feedback(client_id, created desc);
alter table public.feedback enable row level security;
grant select, insert, update, delete on public.feedback to authenticated;
drop policy if exists "feedback read"   on public.feedback;
drop policy if exists "feedback insert" on public.feedback;
drop policy if exists "feedback update" on public.feedback;
drop policy if exists "feedback delete" on public.feedback;
create policy "feedback read"   on public.feedback for select to authenticated using (public.can_see(client_id));
create policy "feedback insert" on public.feedback for insert to authenticated with check (public.is_coach() and public.can_see(client_id) and coach_id = auth.uid());
create policy "feedback update" on public.feedback for update to authenticated using (coach_id = auth.uid()) with check (coach_id = auth.uid());
create policy "feedback delete" on public.feedback for delete to authenticated using (coach_id = auth.uid());

-- The client marks feedback as read.
create or replace function public.feedback_seen() returns void
language sql security definer set search_path = public as $$
  update public.feedback set seen = true where client_id = auth.uid() and not seen;
$$;
grant execute on function public.feedback_seen() to authenticated;

-- The reminder server also reads and sends these.
grant all on public.feedback to service_role;
grant select on public.profiles, public.days, public.weighins to service_role;
grant all on public.private_config, public.push_subs, public.push_log to service_role;
