-- NBTE Slide Show Portal — 0003 private media bucket
-- All originals and display derivatives live in ONE private bucket with clear path separation:
--   media/originals/<activity_id>/<file_id>.<ext>     uploaded source files (never shown directly)
--   media/display/<activity_id>/<file_id>.<ext>       generated display derivatives (webp / pdf)
--   media/permanent/slide-<1|2>/<uuid>.<ext>          permanent slide images
-- There are deliberately NO storage.objects policies for anon/authenticated on this bucket:
-- uploads use one-time signed upload URLs and playback uses short-lived signed URLs, both
-- issued by Netlify Functions after role / publication checks.
--
-- The size limit below (50 MB) must match ALLOWED_UPLOAD_MB. To change it later run:
--   update storage.buckets set file_size_limit = <MB> * 1024 * 1024 where id = 'media';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'media',
  'media',
  false,
  52428800,
  array[
    'image/jpeg', 'image/png', 'image/webp',
    'application/pdf',
    'video/mp4', 'video/quicktime', 'video/webm',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]
)
on conflict (id) do update
  set public = false,
      allowed_mime_types = excluded.allowed_mime_types;

-- Remove any policy that would grant browser access to the private bucket.
do $$
declare r record;
begin
  for r in
    select policyname from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and (coalesce(qual, '') ilike '%''media''%' or coalesce(with_check, '') ilike '%''media''%')
  loop
    execute format('drop policy %I on storage.objects', r.policyname);
  end loop;
end $$;

-- NOTE: the starter's public `activity-files` bucket is intentionally NOT changed here, so the
-- current production screen keeps working until media has been copied. After running
-- `npm run migrate:media` successfully, apply supabase/manual/after_media_copy_lockdown.sql.
