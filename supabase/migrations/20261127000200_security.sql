-- NBTE Slide Show Portal — 0002 helper functions, triggers, RLS and column privileges
-- Principle: the browser only gets the narrowest rights it needs. Anything privileged
-- (users, uploads, deletions, permanent slides, signed URLs) goes through Netlify Functions
-- that use the service role after verifying the caller's JWT and profile.

-- ---------------------------------------------------------------------------------------------
-- Role helpers (SECURITY DEFINER so they can read profiles without recursive RLS)
-- ---------------------------------------------------------------------------------------------
create or replace function public.current_staff_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.role from public.profiles p where p.id = auth.uid() and p.status = 'active'
$$;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.current_staff_role() in ('super_admin', 'media_team', 'ict_staff'), false)
$$;

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.current_staff_role() = 'super_admin', false)
$$;

revoke all on function public.current_staff_role() from public, anon;
revoke all on function public.is_staff() from public, anon;
revoke all on function public.is_super_admin() from public, anon;
grant execute on function public.current_staff_role() to authenticated, service_role;
grant execute on function public.is_staff() to authenticated, service_role;
grant execute on function public.is_super_admin() to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();
drop trigger if exists activities_touch on public.activities;
create trigger activities_touch before update on public.activities for each row execute function public.touch_updated_at();
drop trigger if exists activity_files_touch on public.activity_files;
create trigger activity_files_touch before update on public.activity_files for each row execute function public.touch_updated_at();

-- Stamp authorship from the verified JWT, never from client input.
create or replace function public.activities_stamp()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.created_by := auth.uid();
    end if;
    if new.position is null or new.position = 0 then
      select coalesce(max(position), 0) + 10 into new.position from public.activities;
    end if;
  end if;
  if auth.uid() is not null then
    new.updated_by := auth.uid();
  end if;
  if new.state = 'published' and (tg_op = 'INSERT' or old.state is distinct from 'published') then
    new.published_at := now();
  end if;
  return new;
end $$;

drop trigger if exists activities_stamp on public.activities;
create trigger activities_stamp before insert or update on public.activities for each row execute function public.activities_stamp();

-- Audit publication and schedule changes made directly through the API (RLS-guarded updates).
create or replace function public.activities_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_action text;
  v_email text;
begin
  select email into v_email from public.profiles where id = auth.uid();
  if tg_op = 'INSERT' then
    v_action := 'activity.created';
  elsif old.state is distinct from new.state then
    v_action := 'activity.' || case new.state when 'published' then 'published' when 'unpublished' then 'unpublished' else 'set_draft' end;
  elsif old.starts_at is distinct from new.starts_at or old.expires_at is distinct from new.expires_at then
    v_action := 'activity.rescheduled';
  else
    return new;
  end if;
  insert into public.audit_log (actor_id, actor_email, action, entity_type, entity_id, details)
  values (auth.uid(), v_email, v_action, 'activity', new.id::text,
          jsonb_build_object('title', new.title, 'state', new.state, 'starts_at', new.starts_at, 'expires_at', new.expires_at));
  return new;
end $$;

drop trigger if exists activities_audit on public.activities;
create trigger activities_audit after insert or update on public.activities for each row execute function public.activities_audit();

-- Permanent slides: the two rows can never be deleted, renumbered or retitled.
create or replace function public.permanent_slides_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Permanent slides cannot be deleted';
  end if;
  if new.id <> old.id or new.title <> old.title then
    raise exception 'Permanent slide positions and titles are fixed';
  end if;
  return new;
end $$;

drop trigger if exists permanent_slides_guard on public.permanent_slides;
create trigger permanent_slides_guard before update or delete on public.permanent_slides for each row execute function public.permanent_slides_guard();

-- ---------------------------------------------------------------------------------------------
-- Ordering RPCs (run as the caller, so RLS + column grants still apply)
-- ---------------------------------------------------------------------------------------------
create or replace function public.reorder_activities(ordered_ids uuid[])
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if not public.is_staff() then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  update public.activities a
     set position = o.ord * 10
    from unnest(ordered_ids) with ordinality as o(id, ord)
   where a.id = o.id;
end $$;

create or replace function public.reorder_activity_files(p_activity_id uuid, ordered_ids uuid[])
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if not public.is_staff() then
    raise exception 'Not permitted' using errcode = '42501';
  end if;
  update public.activity_files f
     set position = o.ord * 10
    from unnest(ordered_ids) with ordinality as o(id, ord)
   where f.id = o.id and f.activity_id = p_activity_id;
end $$;

revoke all on function public.reorder_activities(uuid[]) from public, anon;
revoke all on function public.reorder_activity_files(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_activities(uuid[]) to authenticated;
grant execute on function public.reorder_activity_files(uuid, uuid[]) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Row Level Security on EVERY application table
-- ---------------------------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.activities enable row level security;
alter table public.activity_files enable row level security;
alter table public.permanent_slides enable row level security;
alter table public.audit_log enable row level security;


-- Remove any policies left by the starter schema so only the policies below apply.
do $$
declare r record;
begin
  for r in
    select schemaname, tablename, policyname from pg_policies
    where schemaname = 'public' and tablename in ('profiles', 'activities', 'activity_files', 'permanent_slides', 'audit_log')
  loop
    execute format('drop policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;

-- profiles: read own row; Super Administrator reads all. No client writes (functions only).
create policy profiles_select_own on public.profiles for select to authenticated using (id = auth.uid());
create policy profiles_select_admin on public.profiles for select to authenticated using (public.is_super_admin());

-- activities: any active staff member can read, create and edit. Deletion goes through a function
-- so storage objects are cleaned up and audited.
create policy activities_select_staff on public.activities for select to authenticated using (public.is_staff());
create policy activities_insert_staff on public.activities for insert to authenticated with check (public.is_staff());
create policy activities_update_staff on public.activities for update to authenticated using (public.is_staff()) with check (public.is_staff());

-- activity_files: staff can read and edit caption/position only (see column grants). Rows are
-- created/finalised/deleted by functions, so processing_status and paths cannot be forged.
create policy activity_files_select_staff on public.activity_files for select to authenticated using (public.is_staff());
create policy activity_files_update_staff on public.activity_files for update to authenticated using (public.is_staff()) with check (public.is_staff());

-- permanent_slides: staff can read; changes only through the Super-Administrator function.
create policy permanent_slides_select_staff on public.permanent_slides for select to authenticated using (public.is_staff());

-- audit_log: Super Administrator can read; written only by triggers/functions.
create policy audit_log_select_admin on public.audit_log for select to authenticated using (public.is_super_admin());

-- ---------------------------------------------------------------------------------------------
-- Table / column privileges (defence in depth on top of RLS)
-- ---------------------------------------------------------------------------------------------
revoke all on public.profiles, public.activities, public.activity_files, public.permanent_slides, public.audit_log from anon;
revoke all on public.profiles, public.activities, public.activity_files, public.permanent_slides, public.audit_log from authenticated;

grant select on public.profiles to authenticated;
grant select on public.activities to authenticated;
grant insert (title, description, event_date, location, duration_seconds, state, starts_at, expires_at, position)
  on public.activities to authenticated;
grant update (title, description, event_date, location, duration_seconds, state, starts_at, expires_at, position)
  on public.activities to authenticated;
grant select on public.activity_files to authenticated;
grant update (caption, position) on public.activity_files to authenticated;
grant select on public.permanent_slides to authenticated;
grant select on public.audit_log to authenticated;

grant all on public.profiles, public.activities, public.activity_files, public.permanent_slides, public.audit_log to service_role;
grant usage, select on all sequences in schema public to service_role;
