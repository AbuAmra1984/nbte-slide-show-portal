# Starter audit and implementation plan

## Audit basis
The handover lists the starter's files and their known gaps. The starter package itself was **not attached** to this work session. The upgrade was therefore built against the handover's file map and gap list:

- `index.html`, `login.html`, `admin.html`, `screen.html`
- `assets/app.js`
- `netlify/functions/create-user.mjs`
- `supabase/schema.sql`
- `netlify.toml`, `package.json`

The database migrations are written to **upgrade a starter-shaped database in place**:
- they detect and map legacy columns such as `is_published`, `status`, `file_path` and `image_url`
- they normalise loose role names
- they keep every row

A starter-like fixture (`supabase/tests/starter_fixture.sql`) is used in the automated tests to prove this.

When the real starter package is available, compare its `supabase/schema.sql` column names with the candidate list in `scripts/migrate-public-media.mjs`, and pass `--legacy-column` if a different name was used.

## Gaps identified (from the handover) and how each is resolved

| Area | Starter state | Resolution |
|---|---|---|
| Media privacy | Public `activity-files` bucket; anyone with a URL can see drafts | Private `media` bucket with no browser policies. Short-lived signed URLs only for published, in-schedule, ready files (`/api/screen-feed`). Copy script plus lockdown SQL for old media. |
| User creation | One function, depends on config, no lifecycle | `/api/admin-users`: invite, resend, change role, deactivate (with Auth ban), reactivate, guarded delete. Super Administrator only, verified server-side. Audited. `create-user` kept as an alias with the same checks. |
| Uploads | Browser uploads straight to the public bucket, little validation | Shared type/size policy, enforced client-side, server-side and at the bucket. Signed upload URLs. Magic-byte verification. Per-file stages with real progress. Retry without recreating the batch. Cleanup on delete. Image WEBP derivatives. |
| Office documents | Not displayable | Background conversion to PDF (Gotenberg or CloudConvert). PDFs rendered page by page by pdf.js. Clear failure when not configured. |
| Permanent slides | Rows exist, screen not wired | Two fixed rows guarded by a trigger (no delete, retitle or renumber). Super-Admin-only function to replace the image, with the previous image kept. Designed fallback slides. |
| Activity management | Create/publish partial | Full lifecycle: draft, publish, unpublish, edit, delete with confirmation, Lagos-time schedule, drag reorder (batches and files), search and filters, status badges. |
| Public screen | Partial | Two fixed slides then batches. Light caption panel beside or below the media, never over it. Pause/play/prev/next/restart/mute/fullscreen plus keyboard and swipe. Auto-hiding controls. Lagos clock corrected for device drift. Skips broken items. Offline indicator. Wake lock. Responsive. |
| Schema | Single non-idempotent SQL | Three idempotent, non-destructive migrations. RLS on every table. Column-level grants. Audit trigger. Rollback script. Local RLS test harness. |
| Config | Hand-edited public config file | `/api/config` serves only the URL and publishable key from Netlify env vars. The service-role key lives only in functions. |
| Browser code | Monolithic `assets/app.js` | ES modules per page and feature, plus `shared/` rules used by both browser and server. |

## Plan (executed)
1. Shared rules: media policy, schedule, roles.
2. Migrations, RLS and storage, tested against the starter fixture.
3. Functions with a common auth/HTTP/audit library.
4. Design system and public screen.
5. Login, landing page, admin (dashboard, activities, editor and upload queue, users, slides, audit).
6. Tests: unit, database/RLS, real conversion, e2e (Playwright).
7. Documentation: README, admin guide, migration and rollback, conversion, test report.

## Decisions needing NBTE approval
- Document converter (Gotenberg self-hosted vs CloudConvert) and its operating cost.
- Final upload size and video duration limits (defaults: 50 MB, 180 s).
- ~~Official NBTE logo~~ (done: `public/img/nbte-logo.png`, supplied by NBTE).
- Photographs of the NBTE building and the Executive Secretary for the permanent slides, with usage approval.
- Production domain, Super Administrator email and SMTP sender.
