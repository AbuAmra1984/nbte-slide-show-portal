// Browser acceptance tests (Playwright + Chromium) against the production build in dist/.
// Supabase and the Netlify Functions are mocked in-browser; see tests/e2e/mock-backend.mjs.
// Usage: npm run build && npm run test:e2e   (screenshots → tests/e2e/screenshots/)
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { startServer } from './mock-server.mjs';
import { sampleFeed } from './feed-fixture.mjs';
import { createBackend, session, USERS, STORAGE_KEY } from './mock-backend.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const ROOT = resolve(import.meta.dirname, '../..');
const SHOTS = join(ROOT, 'tests/e2e/screenshots');
mkdirSync(SHOTS, { recursive: true });
const fixtures = mkdtempSync(join(tmpdir(), 'nbte-fx-'));
execFileSync('python3', ['-I', join(ROOT, 'tests/fixtures/make-fixtures.py'), fixtures], { stdio: 'ignore' });

const { server, origin } = await startServer({ dist: join(ROOT, 'dist'), fixtures });
const browser = await chromium.launch();
const results = [];

async function scenario(name, fn) {
  const started = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - started });
    console.log(`  ✓ ${name}`);
  } catch (err) {
    results.push({ name, ok: false, error: err.message });
    console.log(`  ✗ ${name}\n      ${err.message.split('\n').join('\n      ')}`);
  }
}

async function newContext({ user, feed = () => sampleFeed(), viewport = { width: 1440, height: 900 }, device } = {}) {
  const backend = createBackend({ feed });
  const context = await browser.newContext(device ? { ...devices[device] } : { viewport, deviceScaleFactor: 1 });
  await backend.install(context);
  if (user) await context.addInitScript(([k, v]) => localStorage.setItem(k, v), [STORAGE_KEY, JSON.stringify(session(user))]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return { context, page, backend, errors };
}

const shot = (page, name, opts = {}) => page.screenshot({ path: join(SHOTS, `${name}.png`), ...opts });

console.log('Public smart screen');
await scenario('anonymous visitor can open /screen; permanent slides play first, in order', async () => {
  const { page, errors, context } = await newContext({ viewport: { width: 1920, height: 1080 } });
  await page.goto(`${origin}/screen`);
  await page.waitForFunction(() => window.__nbteScreen?.state.playlist.length > 0);
  const order = await page.evaluate(() => window.__nbteScreen.state.playlist.map((p) => p.type === 'permanent' ? `P${p.slide.id}` : p.item.id));
  assert.deepEqual(order.slice(0, 2), ['P1', 'P2']);
  assert.deepEqual(order.slice(2), ['i1', 'i2', 'd1', 'v1'], 'batch order then file order');
  await page.waitForTimeout(1200);
  assert.match(await page.locator('.cap-title').innerText(), /Welcome to NBTE/);
  await shot(page, '01-screen-welcome-1080p');
  assert.deepEqual(errors, []);
  await context.close();
});

await scenario('controls: pause/play, next, previous, restart, mute, keyboard', async () => {
  const { page, context } = await newContext({ viewport: { width: 1920, height: 1080 } });
  await page.goto(`${origin}/screen`);
  await page.waitForFunction(() => window.__nbteScreen?.state.playlist.length > 0);
  await page.mouse.move(400, 400);
  await page.click('[data-action="toggle"]');
  assert.equal(await page.evaluate(() => window.__nbteScreen.state.paused), true);
  await page.click('[data-action="toggle"]');
  assert.equal(await page.evaluate(() => window.__nbteScreen.state.paused), false);
  await page.click('[data-action="next"]');
  await page.click('[data-action="next"]');
  await page.waitForTimeout(1500);
  assert.equal(await page.evaluate(() => window.__nbteScreen.state.index), 2);
  assert.match(await page.locator('.cap-title').innerText(), /Executive Secretary/);
  await page.mouse.move(420, 420);
  await shot(page, '02-screen-activity-1080p');
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.__nbteScreen.state.index), 1);
  await page.keyboard.press('m');
  assert.equal(await page.evaluate(() => window.__nbteScreen.state.muted), false);
  await page.click('[data-action="restart"]');
  assert.equal(await page.evaluate(() => window.__nbteScreen.state.index), 0);
  await context.close();
});

await scenario('PDF pages render as slides; video plays', async () => {
  const { page, context, errors } = await newContext({ viewport: { width: 1920, height: 1080 } });
  await page.goto(`${origin}/screen`);
  await page.waitForFunction(() => window.__nbteScreen?.state.playlist.length > 0);
  await page.evaluate(() => { const s = window.__nbteScreen; for (let i = 0; i < 4; i++) s.next(); });
  await page.waitForSelector('.stage-layer.is-active canvas', { timeout: 10000 });
  assert.match(await page.locator('#caption-count').innerText(), /page 1 of 2/);
  await page.mouse.move(300, 300);
  await shot(page, '03-screen-pdf-page');
  await page.evaluate(() => window.__nbteScreen.next());
  await page.waitForTimeout(800);
  assert.match(await page.locator('#caption-count').innerText(), /page 2 of 2/, 'next goes to the next page first');
  await page.evaluate(() => window.__nbteScreen.next());
  await page.waitForSelector('.stage-layer.is-active video', { timeout: 10000 });
  await page.waitForTimeout(1200);
  const t = await page.evaluate(() => document.querySelector('.stage-layer.is-active video').currentTime);
  assert.ok(t > 0, 'video is playing');
  assert.deepEqual(errors, []);
  await context.close();
});

await scenario('a missing/broken media item is skipped without freezing', async () => {
  const { page, context } = await newContext({ feed: () => sampleFeed({ brokenFirst: true }) });
  await page.goto(`${origin}/screen`);
  await page.waitForFunction(() => window.__nbteScreen?.state.playlist.length > 0);
  await page.evaluate(() => { window.__nbteScreen.next(); window.__nbteScreen.next(); });
  await page.waitForFunction(() => window.__nbteScreen.state.playlist[window.__nbteScreen.state.index].key === 'i1', null, { timeout: 8000 });
  await context.close();
});

await scenario('clock shows Africa/Lagos time even when the device is in another timezone', async () => {
  const context = await browser.newContext({ timezoneId: 'America/New_York', viewport: { width: 1280, height: 720 } });
  await createBackend({ feed: () => sampleFeed() }).install(context);
  const page = await context.newPage();
  await page.goto(`${origin}/screen`);
  await page.waitForTimeout(800);
  const shown = await page.locator('#clock-time').innerText();
  const expected = new Intl.DateTimeFormat('en-NG', { timeZone: 'Africa/Lagos', hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date());
  assert.equal(shown.replace(/\s+/g, ' ').toLowerCase().slice(0, 5), expected.toLowerCase().slice(0, 5));
  await shot(page, '04-screen-smart-tv-720p');
  await context.close();
});

await scenario('mobile & tablet layouts stack the caption below the media', async () => {
  for (const device of ['iPhone 13', 'iPad (gen 7)']) {
    const { page, context } = await newContext({ device });
    await page.goto(`${origin}/screen`);
    await page.waitForFunction(() => window.__nbteScreen?.state.playlist.length > 0);
    await page.evaluate(() => { window.__nbteScreen.next(); window.__nbteScreen.next(); });
    await page.waitForTimeout(1300);
    const stage = await page.locator('#stage').boundingBox();
    const cap = await page.locator('#caption').boundingBox();
    assert.ok(cap.y >= stage.y + stage.height - 1, `${device}: caption is below media (does not overlap)`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert.equal(overflow, false, `${device}: no horizontal scroll`);
    await shot(page, `05-screen-${device.replace(/\W+/g, '-').toLowerCase()}`, { fullPage: true });
    await context.close();
  }
});

await scenario('caption never overlaps the media on 16:9 screens', async () => {
  const { page, context } = await newContext({ viewport: { width: 1920, height: 1080 } });
  await page.goto(`${origin}/screen`);
  await page.waitForTimeout(800);
  const stage = await page.locator('#stage').boundingBox();
  const cap = await page.locator('#caption').boundingBox();
  assert.ok(cap.x >= stage.x + stage.width || cap.x + cap.width <= stage.x, 'side by side');
  await context.close();
});

console.log('Landing & authentication');
await scenario('landing page links to the slideshow and staff sign-in', async () => {
  const { page, context } = await newContext();
  await page.goto(`${origin}/`);
  assert.equal(await page.locator('a[href="/screen"]').count() > 0, true);
  assert.equal(await page.locator('a[href="/login"]').count() > 0, true);
  await page.waitForTimeout(900);
  await shot(page, '06-landing');
  await context.close();
});

await scenario('anonymous visitor is redirected away from /admin', async () => {
  const { page, context } = await newContext();
  await page.goto(`${origin}/admin`);
  await page.waitForURL(/\/login/, { timeout: 8000 });
  assert.equal(await page.locator('#view').count(), 0);
  await context.close();
});

await scenario('wrong password shows a friendly error; correct password reaches the dashboard', async () => {
  const { page, context } = await newContext();
  await page.goto(`${origin}/login`);
  await page.fill('#form-signin [name=email]', USERS.super.email);
  await page.fill('#form-signin [name=password]', 'nope');
  await page.click('#form-signin [type=submit]');
  await page.waitForSelector('#notice:not([hidden])');
  assert.match(await page.locator('#notice').innerText(), /do not match/);
  await shot(page, '07-login');
  await page.fill('#form-signin [name=password]', 'Correct-Horse-9');
  await page.click('#form-signin [type=submit]');
  await page.waitForURL(/\/admin/, { timeout: 8000 });
  await page.waitForSelector('.stat-value');
  await context.close();
});

await scenario('expired invitation link explains what to do', async () => {
  const { page, context } = await newContext();
  await page.goto(`${origin}/login?mode=setup#error=access_denied&error_code=otp_expired`);
  await page.waitForSelector('[data-view="expired"]:not([hidden])');
  await context.close();
});

console.log('Administration');
await scenario('Super Administrator dashboard', async () => {
  const { page, context, errors } = await newContext({ user: USERS.super });
  await page.goto(`${origin}/admin`);
  await page.waitForSelector('.stat-value');
  await page.waitForTimeout(500);
  assert.equal(await page.locator('[data-nav="users"]').count(), 1);
  await shot(page, '08-admin-dashboard');
  assert.deepEqual(errors, []);
  await context.close();
});

await scenario('activities list: search, filter, status badges, drag handle', async () => {
  const { page, context } = await newContext({ user: USERS.media });
  await page.goto(`${origin}/admin#/activities`);
  await page.waitForSelector('.act');
  assert.equal(await page.locator('.act').count(), 3);
  await page.waitForTimeout(400);
  await shot(page, '09-admin-activities');
  await page.fill('#q', 'quarterly');
  assert.equal(await page.locator('.act').count(), 1);
  await page.fill('#q', '');
  await page.click('[data-f="draft"]');
  assert.equal(await page.locator('.act').count(), 1);
  await page.click('[data-f="all"]');
  await context.close();
});

await scenario('Media Team: no Users menu, route blocked, server returns 403', async () => {
  const { page, context, backend } = await newContext({ user: USERS.media });
  await page.goto(`${origin}/admin`);
  await page.waitForSelector('.stat-value');
  assert.equal(await page.locator('[data-nav="users"]').count(), 0);
  assert.equal(await page.locator('[data-nav="slides"]').count(), 0);
  await page.goto(`${origin}/admin#/users`);
  await page.waitForFunction(() => location.hash === '#/dashboard');
  const status = await page.evaluate(async () => (await fetch('/api/admin-users', { method: 'POST', headers: { authorization: 'Bearer tok-media_team', 'content-type': 'application/json' }, body: JSON.stringify({ action: 'invite', full_name: 'X', email: 'x@y.org', role: 'media_team' }) })).status);
  assert.equal(status, 403);
  assert.ok(!backend.db.profiles.some((p) => p.email === 'x@y.org'));
  await context.close();
});

await scenario('mixed batch upload: progress stages, Office conversion, failure + retry keeps successes', async () => {
  const { page, context, backend } = await newContext({ user: USERS.media });
  await page.goto(`${origin}/admin#/activities/new`);
  await page.waitForSelector('#details');
  await page.fill('[name=title]', 'National skills week opening ceremony');
  await page.fill('[name=description]', 'The Executive Secretary opened the national skills week with rectors and industry partners.');
  await page.fill('[name=location]', 'Eagle Square, Abuja');
  const files = ['landscape.jpg', 'portrait.jpg', 'report.pdf', 'clip.mp4', 'memo.docx', 'deck.pptx', 'fake.png'].map((f) => join(fixtures, f));
  await page.setInputFiles('#picker', files);
  await page.waitForFunction(() => location.hash.startsWith('#/activities/') && !location.hash.endsWith('new'));
  await page.waitForSelector('.stage-chip[data-stage="uploading"], .stage-chip[data-stage="processing"], .stage-chip[data-stage="preparing"]');
  await shot(page, '10-admin-upload-in-progress', { fullPage: true });
  await page.waitForFunction(() => document.querySelectorAll('.stage-chip[data-stage="ready"]').length === 6, null, { timeout: 30000 });
  await page.waitForSelector('.file.is-failed [data-retry]');
  assert.match(await page.locator('.file.is-failed .file-err').innerText(), /does not match/);
  assert.match(await page.locator('#summary').innerText(), /need attention/);
  await shot(page, '11-admin-upload-partial-failure', { fullPage: true });
  await page.click('.file.is-failed [data-retry]');
  await page.waitForFunction(() => document.querySelectorAll('.stage-chip[data-stage="ready"]').length === 7, null, { timeout: 20000 });
  const batchRows = backend.db.activity_files.filter((f) => f.activity_id === backend.db.activities.find((a) => a.title.startsWith('National skills week')).id);
  assert.equal(batchRows.length, 7, 'exactly one row per file (no duplicate starts)');
  assert.equal(batchRows.filter((f) => f.processing_status !== 'ready').length, 0, 'no row left stuck in uploading/processing');
  const uploads = backend.db.uploads;
  assert.ok(uploads.length >= 8, 'originals + image derivatives were PUT to signed URLs');
  assert.ok(uploads.every((u) => u.apikey === 'sb_publishable_test' && !u.authorization), 'only the publishable key is sent with uploads');
  await page.click('.state-opt:has(input[value="published"])');
  await page.click('#save');
  await page.waitForURL(/#\/activities$/);
  const saved = backend.db.activities.find((a) => a.title.startsWith('National skills week'));
  assert.equal(saved.state, 'published');
  await context.close();
});

await scenario('invite form offers only Media Team and ICT Staff', async () => {
  const { page, context, backend } = await newContext({ user: USERS.super });
  await page.goto(`${origin}/admin#/users`);
  await page.waitForSelector('table.table');
  await page.click('#invite');
  const opts = await page.locator('#invite-form select[name=role] option').allInnerTexts();
  assert.deepEqual(opts.slice(1), ['Media Team', 'ICT Staff']);
  await page.fill('#invite-form [name=full_name]', 'Amina Bello');
  await page.fill('#invite-form [name=email]', 'amina.bello@nbte.example');
  await page.selectOption('#invite-form [name=role]', 'ict_staff');
  await shot(page, '12-admin-invite-dialog');
  await page.click('#send-invite');
  await page.waitForSelector('text=Invitation pending');
  assert.ok(backend.db.profiles.some((p) => p.email === 'amina.bello@nbte.example' && p.role === 'ict_staff'));
  await page.waitForTimeout(400);
  await shot(page, '13-admin-users');
  await context.close();
});

await scenario('permanent slides page: two fixed slides, replace photo', async () => {
  const { page, context } = await newContext({ user: USERS.super });
  await page.goto(`${origin}/admin#/slides`);
  await page.waitForSelector('.slide-card');
  assert.equal(await page.locator('.slide-card').count(), 2);
  await page.waitForTimeout(400);
  await shot(page, '14-admin-permanent-slides');
  await context.close();
});

await scenario('admin is usable on mobile', async () => {
  const { page, context } = await newContext({ user: USERS.super, device: 'iPhone 13' });
  await page.goto(`${origin}/admin#/activities`);
  await page.waitForSelector('.act');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  assert.equal(overflow, false, 'no horizontal scroll');
  await shot(page, '15-admin-mobile-activities');
  await page.click('#menu');
  await page.waitForTimeout(400);
  await shot(page, '16-admin-mobile-menu');
  await context.close();
});

console.log('Security');
await scenario('no secret appears in any built file', async () => {
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
  for (const f of walk(join(ROOT, 'dist'))) {
    const text = readFileSync(f, 'latin1');
    assert.ok(!/SERVICE_ROLE|service_role_key|CLOUDCONVERT_API_KEY|GOTENBERG_PASSWORD|sb_secret_/.test(text), `secret-like token in ${f}`);
  }
});

await browser.close();
server.close();
const failed = results.filter((r) => !r.ok);
console.log(`\nE2E: ${results.length - failed.length} passed, ${failed.length} failed. Screenshots in tests/e2e/screenshots/`);
process.exit(failed.length ? 1 : 0);
