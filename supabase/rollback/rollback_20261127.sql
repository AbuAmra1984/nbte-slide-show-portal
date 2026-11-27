-- Rollback for the 20261127 migrations. DATA-PRESERVING: no table, row or storage object is dropped.
-- It restores the starter's behaviour (public activity-files bucket for the old screen.html) and
-- removes the new functions/triggers/policies. Tables and the extra columns are kept so a later
-- re-run of the migrations resumes where it left off.
--
-- Before running: redeploy the previous Netlify deploy (Deploys → pick prior deploy → "Publish deploy").

begin;

-- 1. Re-open the legacy bucket for the old screen (only if it exists).
update storage.buckets set public = true where id = 'activity-files';
-- If the starter used a read policy, recreate it:
do $$ begin
  if exists (select 1 from storage.buckets where id = 'activity-files') then
    begin
      create policy "Public read activity files (rollback)" on storage.objects for select using (bucket_id = 'activity-files');
    exception when duplicate_object then null; end;
  end if;
end $$;

-- 2. Remove new triggers (the starter did not have them).
drop trigger if exists activities_audit on public.activities;
drop trigger if exists activities_stamp on public.activities;
drop trigger if exists permanent_slides_guard on public.permanent_slides;

-- 3. Relax column grants back to the Supabase defaults so the starter's browser code can write again.
--    RLS stays ENABLED; reapply the starter's own policies from its supabase/schema.sql afterwards.
grant select, insert, update, delete on public.profiles, public.activities, public.activity_files, public.permanent_slides to authenticated;

commit;

-- The private `media` bucket and its objects are left in place (nothing is lost).
-- To re-apply the upgrade later, run the migrations again — they are idempotent.
