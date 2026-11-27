-- Simulates a database created by the STARTER schema (legacy columns, loose roles, no positions).
create table public.profiles (id uuid primary key references auth.users(id) on delete cascade, full_name text, role text);
create table public.activities (id uuid primary key default gen_random_uuid(), title text not null,
  description text, is_published boolean default false, created_at timestamptz default now());
create table public.activity_files (id uuid primary key default gen_random_uuid(),
  activity_id uuid references public.activities(id) on delete cascade, file_path text, created_at timestamptz default now());
create table public.permanent_slides (id smallint primary key, title text not null, image_url text, updated_at timestamptz default now());
alter table public.activities enable row level security;
create policy "anyone can read" on public.activities for select using (true);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000aa', 'legacy.admin@nbte.example');
insert into public.profiles values ('00000000-0000-0000-0000-0000000000aa', 'Legacy Admin', 'Super Admin');
insert into public.activities (id, title, is_published) values
  ('10000000-0000-0000-0000-000000000001', 'Legacy published event', true),
  ('10000000-0000-0000-0000-000000000002', 'Legacy draft', false);
insert into public.activity_files (activity_id, file_path) values ('10000000-0000-0000-0000-000000000001', 'uploads/photo.jpg');
insert into public.permanent_slides (id, title) values (1, 'Welcome to NBTE');
