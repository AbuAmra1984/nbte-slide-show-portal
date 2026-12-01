# NBTE Slide Show Portal

The official portal for publishing National Board for Technical Education (NBTE) Board activities and Executive Secretary events to office smart screens.

| Route | Who | What |
|---|---|---|
| `/` | Everyone | Landing page with links to the slideshow and staff sign-in |
| `/screen` | Everyone (public) | Full-screen slideshow, Africa/Lagos clock, captions, controls |
| `/login` | Staff | Sign-in, invitation completion, password recovery |
| `/admin` | Signed-in staff | Dashboard, activities, uploads, users\*, permanent slides\*, audit log\* (\* Super Administrator only) |

**Stack:** static multi-page frontend built with Vite (vanilla JS modules) on **Netlify**. Privileged work runs in **Netlify Functions**. **Supabase** provides Auth, Postgres (with RLS on every table) and a **private** Storage bucket.

---

## 1. How it works (security model)

```
Browser (publishable key only) ──RLS-guarded reads/edits──▶ Supabase Postgres
        │
        ├─▶ /api/admin-users       (Super Admin) invite / resend / role / deactivate / reactivate / delete
        ├─▶ /api/media-upload      (staff) signed upload URLs → verify bytes → ready / start conversion
        ├─▶ /api/media-delete      (staff) delete files/activities + storage objects (audited)
        ├─▶ /api/media-preview     (staff) 5-minute preview links for drafts
        ├─▶ /api/permanent-slide   (Super Admin) replace slide 1/2 image
        └─▶ /api/screen-feed       (PUBLIC) published + in-schedule items only, as short-lived signed URLs
                                     ▲
           Netlify Functions verify the JWT with Supabase Auth, then read the role from `profiles`.
           They use SUPABASE_SERVICE_ROLE_KEY, which never reaches the browser.
```

* **Private media.** Everything lives in the private `media` bucket:
  * `originals/…` holds uploaded files
  * `display/…` holds generated WEBP images and converted PDFs
  * `permanent/…` holds the two slide images

  No storage policy grants browser access. The screen gets signed URLs (default 15 min) only for published, in-schedule, fully processed items.
* **Roles are never trusted from the browser.**
  * RLS helper functions (`is_staff()`, `is_super_admin()`) read `profiles` for `auth.uid()`.
  * Column grants stop staff from forging `processing_status`, file paths, `created_by` or roles.
  * Functions re-check the role on every call.
* **Audit trail.** `audit_log` records user changes, publish/unpublish/reschedule (database trigger), permanent-slide changes and deletions, with actor, action, target and time.

## 2. Project layout

```
index.html  login.html  admin.html  screen.html     ← routes (/, /login, /admin, /screen)
assets/css/        tokens.css (design system), landing/login/admin/screen.css
assets/js/lib/     config, supabase client, api, ui helpers, icons
assets/js/pages/   one entry module per route
assets/js/admin/   dashboard, activities, editor, upload queue, users, slides, audit
assets/js/screen/  pdf.js renderer
server/            self-hosted Node server (NBTE server option)
deploy/            systemd, Nginx, Gotenberg and update files for an NBTE server
shared/            media policy, schedule & role rules (used by browser AND functions)
netlify/functions/ config, admin-users, create-user (legacy alias), media-upload, media-delete,
                   media-preview, permanent-slide, screen-feed, convert-document-background
supabase/migrations/   0001 core schema · 0002 security/RLS · 0003 private storage
supabase/manual/       after_media_copy_lockdown.sql (run after migrating old media)
supabase/rollback/     data-preserving rollback
supabase/tests/        local Postgres RLS test harness
scripts/               migrate-public-media.mjs, check-secrets.mjs, bootstrap-super-admin.sql
docs/                  ADMIN_GUIDE.md, MIGRATION_AND_ROLLBACK.md, DOCUMENT_CONVERSION.md, TEST_REPORT.md, AUDIT_AND_PLAN.md
tests/                 unit (functions/policy), e2e (Playwright), fixtures generator
```

The starter's single `assets/app.js` has been replaced by the modules above. The starter's `supabase/schema.sql` has been replaced by idempotent migrations.

## 3. Deploy: step by step

### 3.1 Supabase
1. Create a project, or open the existing one. **Take a backup first:** Database → Backups, or `pg_dump`.
2. **SQL Editor:** run, in order:
   1. `supabase/migrations/20261127000100_core_schema.sql`
   2. `supabase/migrations/20261127000200_security.sql`
   3. `supabase/migrations/20261127000300_private_media_storage.sql`

   Alternatively, with the Supabase CLI: `supabase link` then `supabase db push`. The files are idempotent: re-running them is safe and nothing is dropped.
3. **Authentication → Sign In / Providers:** turn **off** “Allow new users to sign up”. Only the Super Administrator invites staff.
4. **Authentication → URL Configuration:**
   * **Site URL:** `https://<your-site>.netlify.app` (or the custom domain), with no trailing slash.
   * **Redirect URLs:** add
     * `https://<your-site>.netlify.app/login`
     * `https://<your-site>.netlify.app/login?mode=setup`
     * `https://<your-site>.netlify.app/login?mode=reset`
     * `https://deploy-preview-*--<your-site>.netlify.app/login*` (deploy previews)
5. **Authentication → Emails / SMTP:** configure NBTE's SMTP sender for production. The built-in mailer is rate-limited. Optionally edit the “Invite user” and “Reset password” templates. SMTP credentials stay in Supabase and never in this repository.
6. **Project Settings → API:** copy the **Project URL**, the **publishable/anon** key and the **service_role / secret** key.

### 3.2 Netlify
1. Connect the Git repository. Netlify reads `netlify.toml`: build command `npm run build`, publish directory `dist`, functions in `netlify/functions`.
2. **Site configuration → Environment variables:**

| Variable | Scope | Required | Notes |
|---|---|---|---|
| `SUPABASE_URL` | Functions + build | ✅ | `https://<ref>.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | Functions | ✅ | Publishable / anon key. Served to the browser via `/api/config` |
| `SUPABASE_SERVICE_ROLE_KEY` | **Functions only** (mark as secret) | ✅ | Never put this in HTML/JS |
| `SITE_URL` | Functions | ✅ | Final URL, no trailing slash. Used in invitation links |
| `ALLOWED_UPLOAD_MB` | Functions | ✅ | e.g. `50`. Keep equal to the bucket limit (see §5) |
| `MAX_VIDEO_SECONDS` | Functions | optional | default `180` |
| `MAX_FILES_PER_BATCH` | Functions | optional | default `40` |
| `SIGNED_URL_TTL_SECONDS` | Functions | optional | default `900` (15 min) |
| `CONVERTER_PROVIDER` | Functions | for Office files | `gotenberg` or `cloudconvert` (see `docs/DOCUMENT_CONVERSION.md`) |
| `GOTENBERG_URL`, `GOTENBERG_USERNAME`, `GOTENBERG_PASSWORD` | Functions | if `gotenberg` | |
| `CLOUDCONVERT_API_KEY`, `CLOUDCONVERT_SANDBOX` | Functions | if `cloudconvert` | |

3. Deploy a **preview** first, then run the acceptance checklist (`docs/TEST_REPORT.md`) before publishing to production.
4. If you use a Supabase **custom domain**, add it to the `Content-Security-Policy` in `netlify.toml`, in `connect-src`, `img-src` and `media-src`.

### 3.3 First Super Administrator
1. Supabase → **Authentication → Users → Invite user** with the approved Super Administrator email.
2. Run `scripts/bootstrap-super-admin.sql` in the SQL editor, after editing the email inside it.
3. The Super Administrator opens the email link, sets a password at `/login` and can then invite staff from **Admin → Users**.

### 3.4 Existing starter data
Follow `docs/MIGRATION_AND_ROLLBACK.md`. In short:
1. Back up.
2. Run the migrations.
3. Run `npm run migrate:media -- --dry-run`, then run it for real to copy files from the old public bucket.
4. Verify the screen.
5. Run `supabase/manual/after_media_copy_lockdown.sql`.

## 3.5 Hosting on an NBTE server instead of Netlify
The portal includes a small Node.js server (`server/index.mjs`). It serves the site and runs the same functions on any Linux server, using Nginx, systemd and an optional Gotenberg converter. See **`docs/NBTE_SERVER_SETUP.md`** for every step.

## 4. Local development

```bash
npm install
cp .env.example .env        # fill in values (never commit .env)
npx netlify dev             # serves Vite + functions on http://localhost:8888
```

## 5. Configuration notes
* **Upload limit.** Keep `ALLOWED_UPLOAD_MB` and the bucket limit equal. Change the bucket with:
  `update storage.buckets set file_size_limit = 100*1024*1024 where id = 'media';`

  Note that the Supabase project's global upload limit (Storage settings) must also allow it. On the Free plan the maximum is 50 MB.
* **Netlify Functions.** They run for up to 10 seconds; the background conversion function runs for up to 15 minutes. Uploads go **directly** from the browser to Supabase Storage, so large videos never pass through Netlify.

## 6. Tests

```bash
npm test             # unit: media policy, schedule, feed, every function's role checks & upload flow, real DOCX/PPTX conversion*
npm run test:db      # spins up local PostgreSQL, applies migrations twice on a starter-shaped DB, checks RLS per role, rollback
npm run build && npm run test:e2e   # Playwright: screen, login, admin flows, mobile layouts, secret scan (screenshots saved)
npm run check:secrets
```
\* The conversion test runs when LibreOffice (`soffice`) is installed. `test:db` needs a local PostgreSQL 14+ (`initdb`, `pg_ctl`).

See `docs/TEST_REPORT.md` for the latest results and the acceptance checklist mapping.

## 7. Documentation
* `docs/NBTE_SERVER_SETUP.md`: run the portal on an NBTE server (Ubuntu, Nginx, HTTPS, Supabase Cloud or self-hosted)
* `docs/ADMIN_GUIDE.md`: for NBTE staff (setup, users, slides, uploads, publishing, scheduling, troubleshooting)
* `docs/MIGRATION_AND_ROLLBACK.md`: safe upgrade from the starter, and how to roll back without losing data
* `docs/DOCUMENT_CONVERSION.md`: Word/PowerPoint conversion options, costs and operations
* `docs/AUDIT_AND_PLAN.md`: audit of the starter and the implementation plan
* `docs/TEST_REPORT.md`: test results and known limitations
