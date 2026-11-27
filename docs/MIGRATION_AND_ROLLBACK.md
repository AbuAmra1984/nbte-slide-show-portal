# Migration plan and rollback procedure

This upgrade is designed so that **no users, rows or media are deleted**. Each step can be undone.

## 0. Before you start
1. **Inventory.** Write down the following:
   * the Netlify site name and current production deploy ID (Netlify → Deploys → the published deploy → copy its ID/permalink)
   * the custom domain
   * the Supabase project ref
   * the number of rows in `profiles`, `activities` and `activity_files`
   * the number of objects in the `activity-files` bucket
2. **Back up the database.** Use Supabase → Database → Backups (Pro plan), or run:
   ```bash
   pg_dump "$DATABASE_URL" --schema=public --schema=storage -Fc -f nbte-before-upgrade.dump
   ```
3. **Back up media (optional but recommended).** Download the `activity-files` bucket using the Supabase CLI or the dashboard.
4. Work on a **new Git branch**. Never deploy straight to production.

## 1. Apply database migrations (safe while the old site is still live)

Run the three files in `supabase/migrations/` in order: SQL editor, or `supabase db push`. What they do:

| File | Effect | Destructive? |
|---|---|---|
| `…0100_core_schema.sql` | Creates or extends `profiles`, `activities`, `activity_files`, `permanent_slides` and `audit_log`. Adds missing columns, normalises legacy role and status values, maps `is_published`/`status` onto `state`, and backfills `position`. | No |
| `…0200_security.sql` | Role helpers, triggers (author stamping, audit, fixed slides), RLS policies, column grants, reorder RPCs. **Replaces the starter's RLS policies.** | Policies only |
| `…0300_private_media_storage.sql` | Creates the private `media` bucket with type and size limits. Leaves `activity-files` untouched. | No |

> ⚠️ After step 1 the **old** browser code can no longer write to the database, because the new column grants and policies block it. Read-only playback of the old screen still works through its public bucket. Plan steps 1–3 in one maintenance window.

Verify with `select role, status, count(*) from profiles group by 1,2;`. Every row should have one of the three roles.

## 2. Deploy the new site as a Deploy Preview
Set the environment variables (README §3.2) and open the preview URL. Add the preview URL to Supabase Auth redirect URLs.

## 3. Copy existing media into the private bucket
```bash
export SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=…     # in your terminal only
npm run migrate:media -- --dry-run                       # review what will be copied
npm run migrate:media                                    # copy + link rows (re-runnable)
```
* The script reads the old path from `legacy_path`, `file_path`, `storage_path`, `path`, `file_url`, `url` or `public_url`. Pass `--legacy-column=<name>` if the starter used a different column.
* Images, PDFs and videos become **Ready** immediately. Word and PowerPoint files are marked for conversion: press **Retry** on them in the admin once the converter is configured.
* Old objects are **not deleted**.

Check `/screen` on the preview: the permanent slides should show, followed by published activities.

## 4. Promote to production
Publish the preview deploy, or merge the branch. Update Supabase **Site URL** to the production URL.

## 5. Close the public bucket (only when step 3 reports 0 failures)
Run `supabase/manual/after_media_copy_lockdown.sql`. It sets `activity-files` to private and removes its public read policies. Objects remain, so this is reversible.

Test: open an old public URL (`…/storage/v1/object/public/activity-files/…`) in a private window. It must fail.

## 6. Afterwards (optional, after a few weeks)
Once you are confident, you may archive or delete the old `activity-files` bucket from the dashboard. This is the **only** destructive step, and it is entirely optional.

---

## Rollback

| Situation | Action |
|---|---|
| New frontend misbehaves | Netlify → Deploys → select the deploy noted in step 0 → **Publish deploy**. Instant; no data change. |
| Need the old database behaviour | Run `supabase/rollback/rollback_20261127.sql`. It re-opens the legacy bucket, removes the new triggers and restores default grants. **Tables, rows, new columns and the private bucket are kept.** Then re-apply the starter's own policies from its `schema.sql` if required. |
| Catastrophic data problem | Restore the backup from step 0 (`pg_restore -d "$DATABASE_URL" nbte-before-upgrade.dump`, or Supabase PITR). |
| Re-apply the upgrade later | Re-run the three migrations. They are idempotent. |

The rollback script and the re-apply path are exercised automatically by `npm run test:db`.

## Migration state record (fill in on the day)
| Item | Value |
|---|---|
| Previous Netlify deploy ID | |
| Backup file / PITR timestamp | |
| Migrations applied (time, by) | |
| `migrate:media` result (copied / skipped / failed) | |
| Lockdown SQL applied (time, by) | |
