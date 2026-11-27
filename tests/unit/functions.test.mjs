// Function-level security & flow tests against an in-memory Supabase.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeSupabase, fakeFetch, req } from './fake-supabase.mjs';
import { __setAdminClientForTests } from '../../netlify/functions/_lib/supabase-admin.mjs';
import adminUsers from '../../netlify/functions/admin-users.mjs';
import createUser from '../../netlify/functions/create-user.mjs';
import mediaUpload from '../../netlify/functions/media-upload.mjs';
import mediaDelete from '../../netlify/functions/media-delete.mjs';
import screenFeed from '../../netlify/functions/screen-feed.mjs';
import permanentSlide from '../../netlify/functions/permanent-slide.mjs';
import configFn from '../../netlify/functions/config.mjs';

const SA = { id: '11111111-1111-4111-8111-111111111111', email: 'sa@nbte.example', token: 'tok-sa', last_sign_in_at: '2026-11-01' };
const MT = { id: '22222222-2222-4222-8222-222222222222', email: 'media@nbte.example', token: 'tok-mt', last_sign_in_at: '2026-11-01' };
const IT = { id: '33333333-3333-4333-8333-333333333333', email: 'ict@nbte.example', token: 'tok-it', last_sign_in_at: '2026-11-01' };
const DS = { id: '44444444-4444-4444-8444-444444444444', email: 'gone@nbte.example', token: 'tok-ds', last_sign_in_at: null };
const ACT_LIVE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ACT_DRAFT = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

let db;
beforeEach(() => {
  process.env.SUPABASE_URL = 'https://proj.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-secret-never-in-browser';
  process.env.SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';
  process.env.SITE_URL = 'https://portal.test';
  process.env.ALLOWED_UPLOAD_MB = '50';
  delete process.env.CONVERTER_PROVIDER;
  db = createFakeSupabase({
    users: [SA, MT, IT, DS],
    profiles: [
      { id: SA.id, full_name: 'Super Admin', email: SA.email, role: 'super_admin', status: 'active' },
      { id: MT.id, full_name: 'Media User', email: MT.email, role: 'media_team', status: 'active' },
      { id: IT.id, full_name: 'ICT User', email: IT.email, role: 'ict_staff', status: 'active' },
      { id: DS.id, full_name: 'Gone User', email: DS.email, role: 'media_team', status: 'disabled' },
    ],
    activities: [
      { id: ACT_LIVE, title: 'Live event', state: 'published', position: 10, duration_seconds: 8, starts_at: null, expires_at: null },
      { id: ACT_DRAFT, title: 'Secret draft', state: 'draft', position: 20, duration_seconds: 8 },
    ],
    files: [
      { id: 'f-live', activity_id: ACT_LIVE, kind: 'image', mime_type: 'image/jpeg', display_path: 'display/live.webp', source_path: 'originals/live.jpg', processing_status: 'ready', position: 10 },
      { id: 'f-draft', activity_id: ACT_DRAFT, kind: 'image', mime_type: 'image/jpeg', display_path: 'display/draft.webp', source_path: 'originals/draft.jpg', processing_status: 'ready', position: 10 },
    ],
  });
  __setAdminClientForTests(db);
  globalThis.fetch = fakeFetch(db);
});

const call = async (fn, path, opts) => {
  const res = await fn(req(path, opts));
  return { status: res.status, body: await res.json() };
};

// --- Acceptance 3: Media Team / ICT cannot manage users, even by direct function call -------
test('anonymous caller is rejected by admin-users (401)', async () => {
  const r = await call(adminUsers, '/api/admin-users', { body: { action: 'list' } });
  assert.equal(r.status, 401);
});
test('forged token is rejected (401)', async () => {
  const r = await call(adminUsers, '/api/admin-users', { token: 'made-up', body: { action: 'list' } });
  assert.equal(r.status, 401);
});
for (const [who, u] of [['Media Team', MT], ['ICT Staff', IT]]) {
  test(`${who} calling admin-users directly gets 403 for every action`, async () => {
    for (const action of ['list', 'invite', 'resend', 'deactivate', 'reactivate', 'delete', 'update_role']) {
      const r = await call(adminUsers, '/api/admin-users', { token: u.token, body: { action, full_name: 'X Y', email: 'x@y.org', role: 'super_admin', user_id: SA.id } });
      assert.equal(r.status, 403, action);
    }
    assert.equal(db.sent.length, 0, 'no email was sent');
  });
  test(`${who} cannot use the legacy create-user route`, async () => {
    const r = await call(createUser, '/.netlify/functions/create-user', { token: u.token, body: { full_name: 'X', email: 'x@y.org', role: 'media_team' } });
    assert.equal(r.status, 403);
  });
  test(`${who} cannot change permanent slides`, async () => {
    const r = await call(permanentSlide, '/api/permanent-slide', { token: u.token, body: { action: 'reset', slide_id: 1 } });
    assert.equal(r.status, 403);
  });
}
test('a deactivated account cannot call any staff function', async () => {
  const r = await call(mediaUpload, '/api/media-upload', { token: DS.token, body: { action: 'status', file_ids: [] } });
  assert.equal(r.status, 403);
});

// --- Acceptance 2: Super Administrator invites staff ----------------------------------------
test('Super Administrator invites Media Team — email link, no password, profile + audit', async () => {
  const r = await call(adminUsers, '/api/admin-users', { token: SA.token, body: { action: 'invite', full_name: 'Amina Bello', email: 'Amina@NBTE.example', role: 'media_team' } });
  assert.equal(r.status, 200);
  assert.equal(r.body.user.role, 'media_team');
  assert.equal(db.sent[0].type, 'invite');
  assert.equal(db.sent[0].opts.redirectTo, 'https://portal.test/login?mode=setup');
  assert.equal(JSON.stringify(db.sent).includes('password'), false, 'no password is set or emailed');
  assert.ok(db.tables.profiles.find((p) => p.email === 'amina@nbte.example' && p.role === 'media_team'));
  assert.equal(db.tables.audit_log.at(-1).action, 'user.invited');
});
test('Super Administrator role can never be assigned through the form', async () => {
  const r = await call(adminUsers, '/api/admin-users', { token: SA.token, body: { action: 'invite', full_name: 'Evil', email: 'e@x.org', role: 'super_admin' } });
  assert.equal(r.status, 400);
});
test('duplicate invite is refused with a helpful message', async () => {
  const r = await call(adminUsers, '/api/admin-users', { token: SA.token, body: { action: 'invite', full_name: 'Media User', email: MT.email, role: 'ict_staff' } });
  assert.equal(r.status, 409);
});
test('deactivate → reactivate → guarded delete', async () => {
  let r = await call(adminUsers, '/api/admin-users', { token: SA.token, body: { action: 'delete', user_id: MT.id, confirm_email: MT.email } });
  assert.equal(r.status, 400, 'must deactivate first');
  r = await call(adminUsers, '/api/admin-users', { token: SA.token, body: { action: 'deactivate', user_id: MT.id } });
  assert.equal(r.status, 200);
  assert.equal(db.authUsers.get(MT.id).ban_duration, '876000h');
  r = await call(adminUsers, '/api/admin-users', { token: MT.token, body: { action: 'list' } });
  assert.equal(r.status, 403, 'deactivated user loses access immediately');
  r = await call(adminUsers, '/api/admin-users', { token: SA.token, body: { action: 'delete', user_id: MT.id, confirm_email: 'wrong@x.org' } });
  assert.equal(r.status, 400);
  r = await call(adminUsers, '/api/admin-users', { token: SA.token, body: { action: 'delete', user_id: MT.id, confirm_email: MT.email } });
  assert.equal(r.status, 200);
  assert.ok(!db.tables.profiles.some((p) => p.id === MT.id));
});
test('Super Administrator cannot deactivate themselves', async () => {
  const r = await call(adminUsers, '/api/admin-users', { token: SA.token, body: { action: 'deactivate', user_id: SA.id } });
  assert.equal(r.status, 400);
});
test('resend uses an invite for never-signed-in users, a reset link otherwise', async () => {
  db.authUsers.get(IT.id).last_sign_in_at = null;
  await call(adminUsers, '/api/admin-users', { token: SA.token, body: { action: 'resend', user_id: IT.id } });
  assert.equal(db.sent.at(-1).type, 'invite');
  db.authUsers.get(IT.id).last_sign_in_at = '2026-11-02';
  await call(adminUsers, '/api/admin-users', { token: SA.token, body: { action: 'resend', user_id: IT.id } });
  assert.equal(db.sent.at(-1).type, 'reset');
});

// --- Acceptance 4: upload flow, verification and retry --------------------------------------
test('upload start validates type & size server-side', async () => {
  let r = await call(mediaUpload, '/api/media-upload', { token: MT.token, body: { action: 'start', activity_id: ACT_DRAFT, name: 'x.exe', mime: 'application/x-msdownload', size: 10 } });
  assert.equal(r.status, 400);
  r = await call(mediaUpload, '/api/media-upload', { token: MT.token, body: { action: 'start', activity_id: ACT_DRAFT, name: 'big.mp4', mime: 'video/mp4', size: 60 * 1024 * 1024 } });
  assert.equal(r.status, 400);
});
test('image upload → verify bytes → ready; spoofed bytes → failed → retry → ready', async () => {
  const r = await call(mediaUpload, '/api/media-upload', { token: IT.token, body: { action: 'start', activity_id: ACT_DRAFT, name: 'photo.png', mime: 'image/png', size: 1234 } });
  assert.equal(r.status, 200);
  const { file, upload } = r.body;
  assert.match(file.source_path, new RegExp(`^originals/${ACT_DRAFT}/${file.id}\\.png$`));
  assert.ok(upload.signed_url);
  // Upload fake bytes that are NOT a PNG
  db.objects.set(file.source_path, new TextEncoder().encode('this is not really a png'));
  let c = await call(mediaUpload, '/api/media-upload', { token: IT.token, body: { action: 'complete', file_id: file.id } });
  assert.equal(c.body.file.processing_status, 'failed');
  assert.match(c.body.file.processing_error, /does not match/);
  // Retry keeps the same row and path
  const retry = await call(mediaUpload, '/api/media-upload', { token: IT.token, body: { action: 'retry', file_id: file.id } });
  assert.equal(retry.body.file.id, file.id);
  db.objects.set(file.source_path, new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  db.objects.set(`display/${ACT_DRAFT}/${file.id}.webp`, new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '));
  c = await call(mediaUpload, '/api/media-upload', { token: IT.token, body: { action: 'complete', file_id: file.id, has_derivative: true } });
  assert.equal(c.body.file.processing_status, 'ready');
  assert.equal(c.body.file.display_path, `display/${ACT_DRAFT}/${file.id}.webp`);
});
test('Office file without a configured converter fails clearly (no raw placeholder)', async () => {
  const r = await call(mediaUpload, '/api/media-upload', { token: MT.token, body: { action: 'start', activity_id: ACT_DRAFT, name: 'deck.pptx', mime: '', size: 5000 } });
  db.objects.set(r.body.file.source_path, new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]));
  const c = await call(mediaUpload, '/api/media-upload', { token: MT.token, body: { action: 'complete', file_id: r.body.file.id } });
  assert.equal(c.body.file.processing_status, 'failed');
  assert.match(c.body.file.processing_error, /conversion is not configured/i);
});
test('Office file with converter goes to processing and triggers the background job', async () => {
  process.env.CONVERTER_PROVIDER = 'gotenberg';
  process.env.GOTENBERG_URL = 'https://gotenberg.internal';
  let triggered = false;
  globalThis.fetch = fakeFetch(db, async (u) => (u.includes('convert-document-background') ? ((triggered = true), new Response(null, { status: 202 })) : null));
  const r = await call(mediaUpload, '/api/media-upload', { token: MT.token, body: { action: 'start', activity_id: ACT_DRAFT, name: 'memo.docx', mime: '', size: 5000 } });
  db.objects.set(r.body.file.source_path, new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]));
  const c = await call(mediaUpload, '/api/media-upload', { token: MT.token, body: { action: 'complete', file_id: r.body.file.id } });
  assert.equal(c.body.file.processing_status, 'processing');
  assert.equal(triggered, true);
});
test('video longer than the limit is rejected', async () => {
  const r = await call(mediaUpload, '/api/media-upload', { token: MT.token, body: { action: 'start', activity_id: ACT_DRAFT, name: 'long.mp4', mime: 'video/mp4', size: 5000 } });
  db.objects.set(r.body.file.source_path, new Uint8Array([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70]));
  const c = await call(mediaUpload, '/api/media-upload', { token: MT.token, body: { action: 'complete', file_id: r.body.file.id, meta: { media_seconds: 600 } } });
  assert.equal(c.body.file.processing_status, 'failed');
});
test('deleting an activity removes rows + storage objects and is audited', async () => {
  db.objects.set('originals/draft.jpg', new Uint8Array([1]));
  const r = await call(mediaDelete, '/api/media-delete', { token: MT.token, body: { activity_id: ACT_DRAFT } });
  assert.equal(r.status, 200);
  assert.ok(!db.tables.activities.some((a) => a.id === ACT_DRAFT));
  assert.ok(!db.objects.has('originals/draft.jpg'));
  assert.equal(db.tables.audit_log.at(-1).action, 'activity.deleted');
});

// --- Acceptance 1, 5, 7: public feed --------------------------------------------------------
test('public feed: permanent slides first, only published/scheduled media, signed URLs only', async () => {
  const r = await call(screenFeed, '/api/screen-feed', { method: 'GET' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.permanent.map((s) => s.title), ['Welcome to NBTE', 'Promoting Quality Technical Education']);
  assert.deepEqual(r.body.activities.map((a) => a.title), ['Live event']);
  const text = JSON.stringify(r.body);
  assert.equal(text.includes('Secret draft'), false);
  assert.equal(text.includes('draft.webp'), false, 'unpublished media is never signed');
  assert.equal(text.includes('originals/'), false, 'originals are never exposed');
  assert.match(r.body.activities[0].items[0].url, /exp=/);
  assert.equal(text.includes('service-role'), false);
});
test('config endpoint exposes only public values', async () => {
  const r = await call(configFn, '/api/config', { method: 'GET' });
  assert.equal(r.body.supabasePublishableKey, 'sb_publishable_test');
  assert.equal(JSON.stringify(r.body).includes('service-role-secret'), false);
});
test('errors never leak internals', async () => {
  const broken = createFakeSupabase({ users: [SA], profiles: [] });
  broken.from = () => { throw new Error('connection string postgres://user:pass@host failed'); };
  __setAdminClientForTests(broken);
  const r = await call(screenFeed, '/api/screen-feed', { method: 'GET' });
  assert.equal(r.status, 500);
  assert.equal(JSON.stringify(r.body).includes('postgres://'), false);
});
test('wrong HTTP method is refused', async () => {
  const r = await call(adminUsers, '/api/admin-users', { method: 'GET' });
  assert.equal(r.status, 405);
});
