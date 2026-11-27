-- Minimal stand-in for the parts of Supabase the migrations depend on (TEST USE ONLY).
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create schema storage;
grant usage on schema public, auth, storage to anon, authenticated, service_role;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated, service_role;
create table storage.buckets (id text primary key, name text, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
-- Simulate the starter's insecure public bucket + policy so the lockdown script is exercised.
insert into storage.buckets (id, name, public) values ('activity-files', 'activity-files', true);
create policy "Public read activity-files" on storage.objects for select using (bucket_id = 'activity-files');
-- Supabase grants table privileges to these roles by default; replicate that so revokes are meaningful.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
grant select on storage.objects to anon, authenticated;
