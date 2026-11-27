-- NBTE Slide Show Portal — 0001 core schema
-- Idempotent and NON-DESTRUCTIVE: safe on a fresh project and on a project created from the
-- starter's supabase/schema.sql. Existing rows are kept; missing columns are added; legacy
-- values are normalised. Nothing is dropped.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  email text,
  role text,
  status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles add column if not exists full_name text;
alter table public.profiles add column if not exists email text;
alter table public.profiles add column if not exists role text;
alter table public.profiles add column if not exists status text;
alter table public.profiles add column if not exists created_at timestamptz not null default now();
alter table public.profiles add column if not exists updated_at timestamptz not null default now();

-- Normalise starter/legacy role spellings before adding constraints.
update public.profiles set role = case
    when lower(replace(replace(coalesce(role, ''), ' ', '_'), '-', '_')) in ('super_admin', 'superadmin', 'super_administrator', 'admin', 'administrator') then 'super_admin'
    when lower(replace(replace(coalesce(role, ''), ' ', '_'), '-', '_')) in ('media_team', 'media', 'mediateam', 'editor') then 'media_team'
    when lower(replace(replace(coalesce(role, ''), ' ', '_'), '-', '_')) in ('ict_staff', 'ict', 'ictstaff', 'staff') then 'ict_staff'
    else 'ict_staff'
  end
where role is null or role not in ('super_admin', 'media_team', 'ict_staff');

update public.profiles set status = case
    when lower(coalesce(status, '')) in ('disabled', 'inactive', 'deactivated', 'suspended', 'false') then 'disabled'
    else 'active'
  end
where status is null or status not in ('active', 'disabled');

-- Backfill email from auth.users where missing.
update public.profiles p set email = u.email from auth.users u where p.id = u.id and p.email is null;

alter table public.profiles alter column role set default 'ict_staff';
alter table public.profiles alter column role set not null;
alter table public.profiles alter column status set default 'active';
alter table public.profiles alter column status set not null;

do $$ begin
  alter table public.profiles add constraint profiles_role_check check (role in ('super_admin', 'media_team', 'ict_staff'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.profiles add constraint profiles_status_check check (status in ('active', 'disabled'));
exception when duplicate_object then null; end $$;

create unique index if not exists profiles_email_key on public.profiles (lower(email));

-- ---------------------------------------------------------------------------------------------
-- activities (an "activity batch": one event with ordered files)
-- ---------------------------------------------------------------------------------------------
create table if not exists public.activities (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  created_at timestamptz not null default now()
);

alter table public.activities add column if not exists description text;
alter table public.activities add column if not exists event_date date;
alter table public.activities add column if not exists location text;
alter table public.activities add column if not exists duration_seconds integer not null default 8;
alter table public.activities add column if not exists state text;
alter table public.activities add column if not exists starts_at timestamptz;
alter table public.activities add column if not exists expires_at timestamptz;
alter table public.activities add column if not exists position integer;
alter table public.activities add column if not exists created_by uuid;
alter table public.activities add column if not exists updated_by uuid;
alter table public.activities add column if not exists published_at timestamptz;
alter table public.activities add column if not exists updated_at timestamptz not null default now();

-- Legacy starter columns (if present) are mapped onto `state` once, then left in place untouched.
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'activities' and column_name = 'is_published') then
    execute $q$update public.activities set state = case when is_published then 'published' else 'draft' end where state is null$q$;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'activities' and column_name = 'status') then
    execute $q$update public.activities set state = case lower(status::text)
        when 'published' then 'published' when 'live' then 'published' when 'active' then 'published'
        when 'unpublished' then 'unpublished' when 'archived' then 'unpublished'
        else 'draft' end
      where state is null$q$;
  end if;
end $$;

update public.activities set state = 'draft' where state is null or state not in ('draft', 'published', 'unpublished');
update public.activities set duration_seconds = least(120, greatest(3, coalesce(duration_seconds, 8)));

-- Deterministic order for existing rows (oldest first) where position is missing.
with ordered as (
  select id, row_number() over (order by coalesce(position, 2147483647), created_at) as rn from public.activities
)
update public.activities a set position = o.rn * 10 from ordered o where a.id = o.id and a.position is null;

alter table public.activities alter column state set default 'draft';
alter table public.activities alter column state set not null;
alter table public.activities alter column position set default 0;
alter table public.activities alter column position set not null;

do $$ begin
  alter table public.activities add constraint activities_state_check check (state in ('draft', 'published', 'unpublished'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.activities add constraint activities_duration_check check (duration_seconds between 3 and 120);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.activities add constraint activities_schedule_check check (expires_at is null or starts_at is null or expires_at > starts_at);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.activities add constraint activities_title_len check (char_length(title) between 1 and 160);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.activities add constraint activities_created_by_fkey foreign key (created_by) references public.profiles (id) on delete set null;
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.activities add constraint activities_updated_by_fkey foreign key (updated_by) references public.profiles (id) on delete set null;
exception when duplicate_object then null; end $$;

create index if not exists activities_feed_idx on public.activities (state, position);

-- ---------------------------------------------------------------------------------------------
-- activity_files (ordered items inside a batch; originals + display derivatives in private storage)
-- ---------------------------------------------------------------------------------------------
create table if not exists public.activity_files (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.activities (id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.activity_files add column if not exists source_path text;
alter table public.activity_files add column if not exists display_path text;
alter table public.activity_files add column if not exists original_name text;
alter table public.activity_files add column if not exists mime_type text;
alter table public.activity_files add column if not exists display_mime_type text;
alter table public.activity_files add column if not exists kind text;
alter table public.activity_files add column if not exists size_bytes bigint;
alter table public.activity_files add column if not exists caption text;
alter table public.activity_files add column if not exists position integer;
alter table public.activity_files add column if not exists processing_status text;
alter table public.activity_files add column if not exists processing_error text;
alter table public.activity_files add column if not exists page_count integer;
alter table public.activity_files add column if not exists media_seconds numeric;
alter table public.activity_files add column if not exists width integer;
alter table public.activity_files add column if not exists height integer;
alter table public.activity_files add column if not exists created_by uuid;
alter table public.activity_files add column if not exists processed_at timestamptz;
alter table public.activity_files add column if not exists updated_at timestamptz not null default now();
-- Holds the old public-bucket object path for rows created by the starter until scripts/migrate-public-media.mjs copies them.
alter table public.activity_files add column if not exists legacy_path text;

-- Rows from the starter that never had processing state: they must be migrated before they can play.
update public.activity_files set processing_status = case when source_path is not null and display_path is not null then 'ready' else 'pending' end
where processing_status is null;
update public.activity_files set processing_status = 'failed', processing_error = coalesce(processing_error, 'Unknown status')
where processing_status not in ('pending', 'uploading', 'uploaded', 'processing', 'ready', 'failed');

with ordered as (
  select id, row_number() over (partition by activity_id order by coalesce(position, 2147483647), created_at) as rn from public.activity_files
)
update public.activity_files f set position = o.rn * 10 from ordered o where f.id = o.id and f.position is null;

alter table public.activity_files alter column processing_status set default 'pending';
alter table public.activity_files alter column processing_status set not null;
alter table public.activity_files alter column position set default 0;
alter table public.activity_files alter column position set not null;

do $$ begin
  alter table public.activity_files add constraint activity_files_status_check
    check (processing_status in ('pending', 'uploading', 'uploaded', 'processing', 'ready', 'failed'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.activity_files add constraint activity_files_kind_check check (kind is null or kind in ('image', 'pdf', 'video', 'office'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.activity_files add constraint activity_files_caption_len check (caption is null or char_length(caption) <= 300);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.activity_files add constraint activity_files_created_by_fkey foreign key (created_by) references public.profiles (id) on delete set null;
exception when duplicate_object then null; end $$;

create index if not exists activity_files_activity_idx on public.activity_files (activity_id, position);

-- ---------------------------------------------------------------------------------------------
-- permanent_slides (exactly two fixed rows; positions are the ids and can never change)
-- ---------------------------------------------------------------------------------------------
create table if not exists public.permanent_slides (
  id smallint primary key,
  title text not null,
  updated_at timestamptz not null default now()
);
alter table public.permanent_slides add column if not exists subtitle text;
alter table public.permanent_slides add column if not exists image_path text;
alter table public.permanent_slides add column if not exists previous_image_path text;
alter table public.permanent_slides add column if not exists alt_text text;
alter table public.permanent_slides add column if not exists updated_by uuid;

do $$ begin
  alter table public.permanent_slides add constraint permanent_slides_fixed_ids check (id in (1, 2));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.permanent_slides add constraint permanent_slides_updated_by_fkey foreign key (updated_by) references public.profiles (id) on delete set null;
exception when duplicate_object then null; end $$;

insert into public.permanent_slides (id, title, subtitle)
values
  (1, 'Welcome to NBTE', 'National Board for Technical Education'),
  (2, 'Promoting Quality Technical Education', 'Skills · Standards · National Development')
on conflict (id) do update set title = excluded.title, subtitle = coalesce(public.permanent_slides.subtitle, excluded.subtitle);

-- ---------------------------------------------------------------------------------------------
-- audit_log
-- ---------------------------------------------------------------------------------------------
create table if not exists public.audit_log (
  id bigint generated by default as identity primary key,
  actor_id uuid,
  actor_email text,
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_log_created_idx on public.audit_log (created_at desc);
