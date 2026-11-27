-- First Super Administrator. 1) Invite the person from Supabase → Authentication → Users → "Invite user".
-- 2) Replace the email below and run this once in the SQL editor.
insert into public.profiles (id, full_name, email, role, status)
select u.id, coalesce(u.raw_user_meta_data->>'full_name', 'Super Administrator'), lower(u.email), 'super_admin', 'active'
from auth.users u
where lower(u.email) = lower('superadmin@nbte.gov.ng')   -- ← EDIT THIS
on conflict (id) do update set role = 'super_admin', status = 'active';

insert into public.audit_log (actor_email, action, entity_type, entity_id, details)
select 'sql-bootstrap', 'user.bootstrap_super_admin', 'profile', u.id::text, jsonb_build_object('email', u.email)
from auth.users u where lower(u.email) = lower('superadmin@nbte.gov.ng');   -- ← EDIT THIS TOO
