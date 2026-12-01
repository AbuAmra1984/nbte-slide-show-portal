# Test report

Run on 27 November 2026, against the production build in `dist/`.

| Suite | Command | Result |
|---|---|---|
| Unit: media policy, schedule, feed, all functions, real Office conversion | `npm test` | **40 / 40 passed** |
| Database: migrations ×2 on a starter-shaped DB, RLS per role, lockdown, rollback, re-apply | `npm run test:db` | **43 / 43 passed** |
| Browser end-to-end (Playwright/Chromium) | `npm run build && npm run test:e2e` | **19 / 19 passed** |
| Secret scan of sources and build | `npm run check:secrets` | **clean** |

Screenshots from the e2e run are written to `tests/e2e/screenshots/`.

## Acceptance checklist (handover §10)

| # | Requirement | Evidence | Status |
|---|---|---|---|
| 1 | Anonymous visitors can use `/screen` but cannot access `/admin` or unpublished media | e2e “anonymous visitor can open /screen…” and “…redirected away from /admin”. DB: anon reads 0 rows from every table. Unit: feed never contains drafts or `originals/` paths. Private bucket has no browser policies. | ✅ |
| 2 | Super Administrator invites staff; invitees set their own passwords | Unit: invite sends a Supabase invite link (`/login?mode=setup`), no password anywhere, profile and audit row created. e2e: invite dialog → “Invitation pending”. Login page handles setup, reset and expired links. | ✅ (live email delivery needs SMTP: see below) |
| 3 | Media Team cannot manage users, even by direct function call | Unit: Media Team and ICT get 403 for **every** `admin-users` action, the legacy `create-user` route and `permanent-slide`; no email sent. DB: cannot read other profiles, change roles, insert profiles or edit slides. e2e: menu hidden, route blocked. | ✅ |
| 4 | Mixed batch upload has clear progress and retry | e2e: JPG + JPG + PDF + MP4 + DOCX + PPTX + a spoofed PNG. Stages are visible, 6 become Ready, the spoofed file fails with a clear message, Retry fixes it without touching the others. Unit: server rejects bad type and size, sniffs bytes, retry keeps the same row and path. | ✅ |
| 5 | Only published/scheduled activities appear; the two permanent slides always come first | Unit (feed): expired, future, draft and still-processing batches are excluded; failed files are skipped; order is by position; slides 1 and 2 are always present and fixed. e2e: playlist order P1, P2, then batch and file order. DB trigger blocks retitle, delete or a third slide. | ✅ |
| 6 | Captions, controls and Nigerian time work on desktop, mobile and smart screens | e2e: pause/play/next/prev/restart/mute/keyboard; PDF pages; video plays; Lagos clock correct with the device set to New York; caption beside the media at 16:9 and below it on iPhone/iPad; no horizontal scroll. | ✅ |
| 7 | No secret exposed; direct access to unpublished media fails | Secret scan; `/api/config` returns only the publishable key; errors never leak internals (unit); private bucket plus lockdown of the legacy public bucket (DB). | ✅ |
| 8 | README, admin guide, migration/rollback steps and tests updated | `README.md`, `docs/ADMIN_GUIDE.md`, `docs/MIGRATION_AND_ROLLBACK.md`, `docs/DOCUMENT_CONVERSION.md`, this report | ✅ |

## What the automated tests do NOT cover (manual checks on the Netlify preview)
The tests use a local PostgreSQL that stands in for Supabase, an in-memory Supabase client for function tests, and a browser-level API mock. Before going live, check the following on the real deploy preview:
1. Invite a test address and confirm the email arrives and the link opens `/login?mode=setup`. This requires Supabase Auth URL settings and SMTP.
2. Upload one file of each type on the preview and confirm it appears on `/screen`.
3. Copy a signed media URL from the screen, wait for it to expire (default 15 min) and confirm it no longer opens. Try a guessed `…/object/public/media/…` URL and confirm it fails.
4. Sign in as a Media Team user and call `/api/admin-users` from the browser console. Expect 403.
5. Run the screen on the actual smart-screen browser for at least an hour (wake lock, video codecs, full screen).

## Known limitations
- **MOV files** play only if they use H.264/AAC, which most phone exports do. Other codecs are skipped on the screen. Export as MP4 if a MOV will not play. Server-side transcoding could be added through CloudConvert if needed.
- **Video duration** is measured in the browser before upload. If the browser cannot read the codec, the server cannot re-measure it, though the size limit still applies.
- **Office conversion** requires an approved provider (`docs/DOCUMENT_CONVERSION.md`). Without one, Office uploads fail clearly and staff upload a PDF instead.
- **Screen refresh**: newly published items appear within about 5 minutes (configurable through `SIGNED_URL_TTL_SECONDS`).
- **Logo**: the official NBTE logo is in `public/img/nbte-logo.png` (plus `nbte-logo-256.png` and favicons). To update it, replace those files, keeping the same names.
