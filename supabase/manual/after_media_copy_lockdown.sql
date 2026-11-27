-- Run ONLY after `npm run migrate:media` reports 0 failures and the new screen has been verified.
-- Makes the starter's public bucket private and removes its public read policies.
-- Objects are NOT deleted, so this step is fully reversible (see supabase/rollback/).

update storage.buckets set public = false where id = 'activity-files';

do $$
declare r record;
begin
  for r in
    select policyname from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and (coalesce(qual, '') ilike '%activity-files%' or coalesce(with_check, '') ilike '%activity-files%')
  loop
    execute format('drop policy %I on storage.objects', r.policyname);
  end loop;
end $$;
