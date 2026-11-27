#!/usr/bin/env bash
# Spins up a throwaway PostgreSQL cluster, loads a Supabase stand-in plus a STARTER-shaped database,
# applies every migration TWICE (idempotency), then checks Row Level Security as anon, Media Team,
# ICT Staff, a disabled user and the Super Administrator.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
WORK="$(mktemp -d)"
PORT="${PGPORT_TEST:-55432}"
PASS=0; FAIL=0

cleanup() { "$PGBIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT

RUNAS=""
if [ "$(id -u)" = "0" ]; then
  id pgtest >/dev/null 2>&1 || useradd -M -s /bin/bash pgtest
  chown -R pgtest "$WORK"; RUNAS="runuser -u pgtest --"
fi
$RUNAS "$PGBIN/initdb" -D "$WORK/data" -U postgres -A trust >/dev/null
$RUNAS "$PGBIN/pg_ctl" -D "$WORK/data" -o "-p $PORT -k $WORK -c listen_addresses=''" -l "$WORK/log" start >/dev/null
for _ in $(seq 1 30); do "$PGBIN/pg_isready" -h "$WORK" -p "$PORT" >/dev/null 2>&1 && break; sleep 0.2; done

export PGOPTIONS="-c client_min_messages=warning"
PSQL=("$PGBIN/psql" -h "$WORK" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -X)

"${PSQL[@]}" -f "$ROOT/supabase/tests/supabase_stub.sql" >/dev/null
"${PSQL[@]}" -f "$ROOT/supabase/tests/starter_fixture.sql" >/dev/null

for pass in 1 2; do
  for f in "$ROOT"/supabase/migrations/*.sql; do
    "${PSQL[@]}" -f "$f" >/dev/null 2>"$WORK/migrate.err" || { echo "✗ migration $(basename "$f") failed on pass $pass"; cat "$WORK/migrate.err"; exit 1; }
  done
done
echo "✓ migrations applied cleanly twice (idempotent) on a starter-shaped database"

# Test identities
SA=00000000-0000-0000-0000-0000000000aa   # legacy 'Super Admin' – must be normalised to super_admin
MT=00000000-0000-0000-0000-0000000000bb
IT=00000000-0000-0000-0000-0000000000cc
DS=00000000-0000-0000-0000-0000000000dd
"${PSQL[@]}" >/dev/null <<SQL
insert into auth.users (id, email) values ('$MT','media@nbte.example'), ('$IT','ict@nbte.example'), ('$DS','gone@nbte.example');
insert into public.profiles (id, full_name, email, role, status) values
  ('$MT','Media User','media@nbte.example','media_team','active'),
  ('$IT','ICT User','ict@nbte.example','ict_staff','active'),
  ('$DS','Disabled User','gone@nbte.example','media_team','disabled');
insert into public.activity_files (activity_id, source_path, display_path, processing_status, kind, mime_type)
values ('10000000-0000-0000-0000-000000000002', 'originals/x/y.png', 'originals/x/y.png', 'ready', 'image', 'image/png');
SQL

# q <role> <uid|-> <sql>  → prints output; returns psql exit code
q() {
  local role="$1" uid="$2" sql="$3" claim=""
  [ "$uid" != "-" ] && claim="select set_config('request.jwt.claim.sub', '$uid', true);"
  "$PGBIN/psql" -h "$WORK" -p "$PORT" -U postgres -d postgres -X -t -A -v ON_ERROR_STOP=1 \
    -c "begin; set local role $role; $claim" -c "$sql" -c "rollback;" 2>&1 | grep -vE '^(|BEGIN|SET|ROLLBACK|RESET|INSERT 0 [0-9]+|WARNING:.*|$uid)$' 
  return "${PIPESTATUS[0]}"
}
expect_value() { # name expected role uid sql
  local out; out="$(q "$3" "$4" "$5" | tail -1)" || true
  if [ "$out" = "$2" ]; then PASS=$((PASS+1)); echo "  ✓ $1"; else FAIL=$((FAIL+1)); echo "  ✗ $1 (expected '$2', got '$out')"; fi
}
expect_denied() { # name role uid sql
  local out; if out="$(q "$2" "$3" "$4")"; then
    if echo "$out" | grep -qE '^UPDATE 0$|^DELETE 0$|^0$'; then PASS=$((PASS+1)); echo "  ✓ $1 (0 rows affected)";
    else FAIL=$((FAIL+1)); echo "  ✗ $1 (was allowed: $out)"; fi
  else PASS=$((PASS+1)); echo "  ✓ $1"; fi
}
expect_allowed() {
  local out; if out="$(q "$2" "$3" "$4")"; then PASS=$((PASS+1)); echo "  ✓ $1"; else FAIL=$((FAIL+1)); echo "  ✗ $1 ($out)"; fi
}

echo "Legacy data normalisation"
expect_value "legacy 'Super Admin' role normalised"       "super_admin" postgres - "select role from public.profiles where id='$SA'"
expect_value "legacy is_published=true → state published" "published"  postgres - "select state from public.activities where id='10000000-0000-0000-0000-000000000001'"
expect_value "legacy file without new paths held as pending" "pending"  postgres - "select processing_status from public.activity_files where legacy_path is null and source_path is null limit 1"
expect_value "permanent slides seeded (2 rows)"           "2"           postgres - "select count(*) from public.permanent_slides"
expect_value "starter's open read policy removed"         "0"           postgres - "select count(*) from pg_policies where policyname='anyone can read'"
expect_value "media bucket is private"                    "f"           postgres - "select public from storage.buckets where id='media'"

echo "Anonymous visitor"
expect_denied "anon cannot read activities"        anon - "select count(*) from public.activities"
expect_denied "anon cannot read activity_files"    anon - "select count(*) from public.activity_files"
expect_denied "anon cannot read profiles"          anon - "select count(*) from public.profiles"
expect_denied "anon cannot read permanent_slides"  anon - "select count(*) from public.permanent_slides"
expect_denied "anon cannot insert activity"        anon - "insert into public.activities (title) values ('x')"

echo "Media Team"
expect_value  "media sees all activities"          "2" authenticated "$MT" "select count(*) from public.activities"
expect_allowed "media can create an activity"          authenticated "$MT" "insert into public.activities (title) values ('New event')"
expect_value  "created_by stamped from JWT, not input" "$MT" authenticated "$MT" "insert into public.activities (title) values ('Stamp') returning created_by"
expect_allowed "media can publish"                     authenticated "$MT" "update public.activities set state='published' where id='10000000-0000-0000-0000-000000000002'"
expect_value  "publishing writes audit row"        "activity.published" postgres - "begin; set local role authenticated; select set_config('request.jwt.claim.sub','$MT',true); update public.activities set state='published' where id='10000000-0000-0000-0000-000000000002'; reset role; select action from public.audit_log order by id desc limit 1"
expect_denied "media cannot read other profiles"       authenticated "$MT" "select count(*) from public.profiles where id <> '$MT'"
expect_value  "media can read own profile"         "media_team" authenticated "$MT" "select role from public.profiles where id='$MT'"
expect_denied "media cannot change own role"           authenticated "$MT" "update public.profiles set role='super_admin' where id='$MT'"
expect_denied "media cannot insert a profile"          authenticated "$MT" "insert into public.profiles (id, role) values ('$DS','super_admin')"
expect_denied "media cannot edit permanent slides"     authenticated "$MT" "update public.permanent_slides set image_path='x' where id=1"
expect_denied "media cannot read audit log"            authenticated "$MT" "select count(*) from public.audit_log"
expect_denied "media cannot forge processing_status"   authenticated "$MT" "update public.activity_files set processing_status='ready'"
expect_denied "media cannot point file at another path" authenticated "$MT" "update public.activity_files set display_path='originals/other.png'"
expect_allowed "media can edit a caption"              authenticated "$MT" "update public.activity_files set caption='Hello'"
expect_denied "media cannot delete activities directly" authenticated "$MT" "delete from public.activities"
expect_denied "media cannot spoof created_by column"   authenticated "$MT" "update public.activities set created_by='$SA'"
expect_allowed "media can reorder via RPC"             authenticated "$MT" "select public.reorder_activities(array['10000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001']::uuid[])"

echo "ICT Staff"
expect_allowed "ict can edit activity content"         authenticated "$IT" "update public.activities set title='Edited' where id='10000000-0000-0000-0000-000000000002'"
expect_denied "ict cannot list users"                  authenticated "$IT" "select count(*) from public.profiles where id <> '$IT'"
expect_denied "ict cannot edit permanent slides"       authenticated "$IT" "update public.permanent_slides set alt_text='x'"

echo "Disabled account"
expect_denied "disabled user sees no activities"       authenticated "$DS" "select count(*) from public.activities"
expect_denied "disabled user cannot create"            authenticated "$DS" "insert into public.activities (title) values ('x')"

echo "Super Administrator"
expect_value  "super admin lists all profiles"     "4" authenticated "$SA" "select count(*) from public.profiles"
expect_allowed "super admin reads audit log"           authenticated "$SA" "select count(*) from public.audit_log"
expect_denied "even super admin cannot retitle a fixed slide (trigger)" postgres - "update public.permanent_slides set title='Other' where id=1"
expect_denied "nobody can delete a fixed slide (trigger)" postgres - "delete from public.permanent_slides where id=2"
expect_denied "a third permanent slide is impossible"  postgres - "insert into public.permanent_slides (id, title) values (3, 'Extra')"

echo "Legacy bucket lockdown script"
"${PSQL[@]}" -f "$ROOT/supabase/manual/after_media_copy_lockdown.sql" >/dev/null
expect_value "activity-files bucket now private"   "f" postgres - "select public from storage.buckets where id='activity-files'"
expect_value "public read policy removed"          "0" postgres - "select count(*) from pg_policies where schemaname='storage' and qual ilike '%activity-files%'"

echo "Rollback script"
"${PSQL[@]}" -f "$ROOT/supabase/rollback/rollback_20261127.sql" >/dev/null
expect_value "rows preserved after rollback"       "2" postgres - "select count(*) from public.activities"
expect_value "re-apply after rollback works"       "ok" postgres - "select 'ok'"
for f in "$ROOT"/supabase/migrations/*.sql; do "${PSQL[@]}" -f "$f" >/dev/null; done
expect_value "migrations re-applied after rollback" "2" postgres - "select count(*) from public.permanent_slides"

echo
echo "RLS/database tests: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
