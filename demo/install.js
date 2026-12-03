// OFFLINE DEMO ONLY — never included in the production build.
// Replaces Supabase + Netlify Functions with an in-browser backend so the portal can be previewed
// without any accounts. Data is shared between pages (tabs) and kept for the browser session.
import { isLive, isBatchReady, playableFiles } from '../shared/schedule.js';
import delegation from './assets/delegation.jpg';
import ceremony from './assets/ceremony.jpg';
import workshop from './assets/workshop.jpg';
import campus from './assets/campus.jpg';
import reportPdf from './assets/report.pdf';
import highlights from './assets/highlights.mp4';
import * as pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs';

// Sandboxed preview frames cannot start web workers, so pdf.js runs on the main thread in the demo.
if (pdfjsWorker.WorkerMessageHandler) globalThis.pdfjsWorker = pdfjsWorker;

const SUPA = 'https://demo.supabase.co';
const PAGE = document.body.className.includes('screen') ? 'screen' : document.body.className.includes('auth') ? 'login' : document.body.className.includes('admin') ? 'admin' : 'landing';

// ---------------------------------------------------------------------------------------------
// Shared store: lives on the top window when pages are tabs (iframes), persisted when possible.
// ---------------------------------------------------------------------------------------------
const host = (() => {
  try {
    if (window.parent && window.parent !== window && window.parent.__nbteDemoHost) return window.parent;
  } catch { /* cross-origin */ }
  return window;
})();
const KEY = 'nbte-demo-v2'; // bumped so browsers drop older sample data
const safeGet = () => { try { return JSON.parse(host.localStorage.getItem(KEY)); } catch { return null; } };
const safeSet = (v) => { try { host.localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* memory only */ } };

const USERS = {
  super: { id: '11111111-1111-4111-8111-111111111111', email: 'superadmin@nbte.demo', full_name: 'Demo Administrator', role: 'super_admin' },
  media: { id: '22222222-2222-4222-8222-222222222222', email: 'media@nbte.demo', full_name: 'Demo Media Officer', role: 'media_team' },
  ict: { id: '33333333-3333-4333-8333-333333333333', email: 'ict@nbte.demo', full_name: 'Demo ICT Officer', role: 'ict_staff' },
};
const DEMO_MEDIA = { 'demo/delegation': delegation, 'demo/ceremony': ceremony, 'demo/workshop': workshop, 'demo/campus': campus, 'demo/report': reportPdf, 'demo/highlights': highlights };

function seed() {
  const now = Date.now();
  const iso = (days) => new Date(now + days * 864e5).toISOString();
  const day = (days) => new Date(now + days * 864e5).toISOString().slice(0, 10);
  const A = (n) => `a0000000-0000-4000-8000-00000000000${n}`;
  const F = (n) => `f0000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;
  const file = (n, act, name, kind, path, pos, extra = {}) => ({ id: F(n), activity_id: A(act), original_name: name, kind, mime_type: { image: 'image/jpeg', pdf: 'application/pdf', video: 'video/mp4', office: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' }[kind], display_mime_type: kind === 'video' ? 'video/mp4' : kind === 'image' ? 'image/jpeg' : 'application/pdf', size_bytes: 180000 + n * 9137, caption: '', position: pos, processing_status: 'ready', display_path: path, page_count: kind === 'pdf' || kind === 'office' ? 2 : null, created_at: iso(-3), ...extra });
  return {
    session: null,
    profiles: Object.values(USERS).map((u, i) => ({ ...u, status: 'active', created_at: iso(-40 + i), updated_at: iso(-40 + i), last_sign_in_at: iso(-i), invitation_pending: false })),
    activities: [
      { id: A(1), title: 'Executive Secretary receives delegation on polytechnic accreditation', description: 'The Executive Secretary hosted a delegation of rectors to review the 2027 accreditation calendar and new quality-assurance benchmarks for national diploma programmes.', event_date: day(-3), location: 'NBTE Headquarters, Kaduna', duration_seconds: 8, state: 'published', starts_at: null, expires_at: null, position: 10, created_at: iso(-4), updated_at: iso(-1), published_at: iso(-3) },
      { id: A(2), title: 'Board presents quarterly accreditation report', description: 'Highlights of programmes reviewed and institutions visited this quarter, presented to the Board.', event_date: day(-1), location: 'Board Room', duration_seconds: 7, state: 'published', starts_at: null, expires_at: null, position: 20, created_at: iso(-2), updated_at: iso(-1), published_at: iso(-1) },
      { id: A(3), title: 'National TVET skills fair 2026', description: 'Students and industry partners showcase innovations in technical and vocational education.', event_date: day(5), location: 'Eagle Square, Abuja', duration_seconds: 8, state: 'published', starts_at: iso(4), expires_at: iso(12), position: 30, created_at: iso(-1), updated_at: iso(-1) },
      { id: A(4), title: 'Award ceremony for outstanding polytechnics (draft)', description: 'Recognising institutions with exemplary accreditation results.', event_date: day(9), location: '', duration_seconds: 8, state: 'draft', starts_at: null, expires_at: null, position: 40, created_at: iso(0), updated_at: iso(0) },
    ],
    activity_files: [
      file(1, 1, 'delegation-arrival.jpg', 'image', 'demo/delegation', 10, { caption: 'Rectors arrive at NBTE Headquarters' }),
      file(2, 1, 'campus-tour.jpg', 'image', 'demo/campus', 20),
      file(3, 1, 'workshop-session.jpg', 'image', 'demo/workshop', 30, { caption: 'Working session on quality benchmarks' }),
      file(4, 2, 'quarterly-report.pptx', 'office', 'demo/report', 10),
      file(5, 2, 'highlights.mp4', 'video', 'demo/highlights', 20, { caption: 'Highlights from the quarter' }),
      file(6, 3, 'skills-fair.jpg', 'image', 'demo/ceremony', 10),
      file(7, 4, 'award-ceremony.jpg', 'image', 'demo/ceremony', 10),
    ],
    permanent_slides: [
      { id: 1, title: 'Welcome to NBTE', subtitle: 'National Board for Technical Education', image_path: null, alt_text: '', updated_at: iso(-10) },
      { id: 2, title: 'Promoting Quality Technical Education', subtitle: 'Skills · Standards · National Development', image_path: null, alt_text: '', updated_at: iso(-10) },
    ],
    audit_log: [
      { id: 3, actor_email: USERS.media.email, action: 'activity.published', entity_type: 'activity', entity_id: A(2), details: { title: 'Board presents quarterly accreditation report' }, created_at: iso(-1) },
      { id: 2, actor_email: USERS.super.email, action: 'user.invited', entity_type: 'profile', entity_id: USERS.ict.id, details: { email: USERS.ict.email }, created_at: iso(-20) },
      { id: 1, actor_email: USERS.super.email, action: 'activity.published', entity_type: 'activity', entity_id: A(1), details: { title: 'Executive Secretary receives delegation' }, created_at: iso(-3) },
    ],
  };
}

if (!host.__nbteDemoHost) host.__nbteDemoHost = { db: null, media: {} };
const H = host.__nbteDemoHost;
if (!H.db) H.db = safeGet() || seed();
const db = H.db;
const media = H.media; // path -> object/data URL for files uploaded during this session
const save = () => safeSet(db);
const mediaUrl = (path) => DEMO_MEDIA[path] || media[path] || null;
const audit = (actor, action, entity_type, entity_id, details = {}) => db.audit_log.unshift({ id: Date.now(), actor_email: actor?.email, action, entity_type, entity_id, details, created_at: new Date().toISOString() });

// Auth storage shared across tabs (supabase-js uses this instead of localStorage in the demo).
globalThis.__nbteAuthStorage = {
  getItem: (k) => (k.endsWith('auth-token') ? (db.session ? JSON.stringify(db.session) : null) : null),
  setItem: (k, v) => { if (k.endsWith('auth-token')) { db.session = JSON.parse(v); save(); } },
  removeItem: (k) => { if (k.endsWith('auth-token')) { db.session = null; save(); } },
};
function sessionFor(u) {
  return { access_token: `demo-${u.id}`, refresh_token: 'demo', token_type: 'bearer', expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400,
    user: { id: u.id, email: u.email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: { full_name: u.full_name } } };
}
const currentUser = (headers) => {
  const auth = headers.get('authorization') || '';
  const id = auth.replace('Bearer demo-', '');
  const p = db.profiles.find((x) => x.id === id);
  return p && p.status === 'active' ? p : null;
};

// ---------------------------------------------------------------------------------------------
// fetch() interception
// ---------------------------------------------------------------------------------------------
const realFetch = window.fetch.bind(window);
const J = (body, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

window.fetch = async (input, init = {}) => {
  const req = input instanceof Request ? input : null;
  const raw = req ? req.url : input instanceof URL ? input.href : String(input);
  if (!raw.startsWith(SUPA) && !raw.includes('/api/')) return realFetch(input, init);
  const method = (init.method || req?.method || 'GET').toUpperCase();
  const headers = new Headers(init.headers || req?.headers || {});
  const bodyText = init.body != null ? (typeof init.body === 'string' ? init.body : null) : req ? await req.clone().text().catch(() => null) : null;
  const body = bodyText ? (() => { try { return JSON.parse(bodyText); } catch { return {}; } })() : {};
  if (raw.startsWith('/api/') || raw.includes('/api/')) {
    await wait(120);
    return api(new URL(raw, 'https://demo.local').pathname.replace('/api/', ''), body, headers);
  }
  if (raw.startsWith(SUPA)) {
    await wait(60);
    const url = new URL(raw);
    if (url.pathname.startsWith('/auth/v1/')) return authRoute(url, method, body, headers);
    if (url.pathname.startsWith('/rest/v1/')) return rest(url, method, body, headers);
    return J({});
  }
  return realFetch(input, init);
};

function authRoute(url, method, body, headers) {
  const p = url.pathname;
  if (p.endsWith('/token')) {
    const u = db.profiles.find((x) => x.email.toLowerCase() === String(body.email || '').toLowerCase());
    if (!u || !body.password) return J({ error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials', code: 'invalid_credentials' }, 400);
    if (u.status !== 'active') return J({ msg: 'User is banned', code: 'user_banned' }, 400);
    u.last_sign_in_at = new Date().toISOString();
    u.invitation_pending = false;
    save();
    return J(sessionFor(u));
  }
  if (p.endsWith('/logout')) return new Response(null, { status: 204 });
  if (p.endsWith('/recover')) return J({});
  if (p.endsWith('/user')) {
    const u = currentUser(headers);
    return u ? J(sessionFor(u).user) : J({ msg: 'invalid' }, 401);
  }
  return J({});
}

function filtersOf(url) {
  const fs = [];
  for (const [k, v] of url.searchParams) {
    if (['select', 'order', 'limit', 'offset', 'columns'].includes(k)) continue;
    const m = /^(eq|in|is)\.(.*)$/.exec(v);
    if (!m) continue;
    if (m[1] === 'eq') fs.push((r) => String(r[k]) === m[2]);
    else if (m[1] === 'is') fs.push((r) => r[k] == null);
    else { const list = m[2].replace(/^\(|\)$/g, '').split(',').map((s) => s.replace(/"/g, '')); fs.push((r) => list.includes(String(r[k]))); }
  }
  return fs;
}

function rest(url, method, body, headers) {
  const user = currentUser(headers);
  const single = (headers.get('accept') || '').includes('vnd.pgrst.object');
  const reply = (rows, status = 200) => (single ? (rows.length ? J(rows[0], status) : J({ code: 'PGRST116', message: 'no rows' }, 406)) : J(rows, status));
  const path = url.pathname.replace('/rest/v1/', '');
  if (!user) return reply([]); // RLS: anonymous sees nothing

  if (path.startsWith('rpc/')) {
    const list = path.endsWith('reorder_activities') ? db.activities : db.activity_files;
    body.ordered_ids.forEach((id, i) => { const r = list.find((x) => x.id === id); if (r) r.position = (i + 1) * 10; });
    save();
    return new Response(null, { status: 204 });
  }
  let rows = db[path] || [];
  if (path === 'profiles' && user.role !== 'super_admin') rows = rows.filter((r) => r.id === user.id);
  if (path === 'audit_log' && user.role !== 'super_admin') rows = [];
  const fs = filtersOf(url);
  if (method === 'GET' || method === 'HEAD') {
    let out = rows.filter((r) => fs.every((f) => f(r)));
    const order = url.searchParams.get('order');
    if (order) { const [col, dir] = order.split('.'); out = [...out].sort((a, b) => ((a[col] ?? '') > (b[col] ?? '') ? 1 : -1) * (dir === 'desc' ? -1 : 1)); }
    if (path === 'activities' && (url.searchParams.get('select') || '').includes('activity_files')) {
      out = out.map((a) => ({ ...a, activity_files: db.activity_files.filter((f) => f.activity_id === a.id) }));
    }
    const limit = Number(url.searchParams.get('limit'));
    if (limit) out = out.slice(0, limit);
    return reply(out.map((r) => ({ ...r })));
  }
  if (method === 'POST' && path === 'activities') {
    const row = { id: crypto.randomUUID(), position: Math.max(0, ...db.activities.map((a) => a.position)) + 10, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), created_by: user.id, ...body };
    db.activities.push(row);
    audit(user, 'activity.created', 'activity', row.id, { title: row.title });
    if (row.state === 'published') audit(user, 'activity.published', 'activity', row.id, { title: row.title });
    save();
    return reply([row], 201);
  }
  if (method === 'PATCH' && (path === 'activities' || path === 'activity_files')) {
    const hit = rows.filter((r) => fs.every((f) => f(r)));
    hit.forEach((r) => {
      if (path === 'activities' && body.state && body.state !== r.state) audit(user, `activity.${body.state === 'draft' ? 'set_draft' : body.state}`, 'activity', r.id, { title: body.title || r.title });
      const allowed = path === 'activity_files' ? { caption: body.caption, position: body.position } : body;
      Object.entries(allowed).forEach(([k, v]) => v !== undefined && (r[k] = v));
      r.updated_at = new Date().toISOString();
    });
    save();
    return reply(hit);
  }
  return J({ code: '42501', message: 'permission denied' }, 403);
}

// ---------------------------------------------------------------------------------------------
// Netlify Function stand-ins (same role rules as the real functions)
// ---------------------------------------------------------------------------------------------
function api(name, body, headers) {
  const user = currentUser(headers);
  const deny = (status, error) => J({ error }, status);
  if (name === 'config') return J({ configured: true, supabaseUrl: SUPA, supabasePublishableKey: 'sb_publishable_demo', uploadMb: 50, maxVideoSeconds: 180, maxFilesPerBatch: 40, converterEnabled: true, timezone: 'Africa/Lagos' });
  if (name === 'screen-feed') return J(feed());
  if (!user) return deny(401, 'Please sign in again.');
  if ((name === 'admin-users' || name === 'permanent-slide') && user.role !== 'super_admin') return deny(403, 'You do not have permission to do that.');

  if (name === 'admin-users') {
    const target = db.profiles.find((p) => p.id === body.user_id);
    switch (body.action) {
      case 'list': return J({ users: db.profiles });
      case 'invite': {
        if (!['media_team', 'ict_staff'].includes(body.role)) return deny(400, 'Choose either Media Team or ICT Staff.');
        if (db.profiles.some((p) => p.email.toLowerCase() === body.email.toLowerCase())) return deny(409, 'A staff member with this email already exists. Use “Resend invitation” instead.');
        const p = { id: crypto.randomUUID(), full_name: body.full_name, email: body.email.toLowerCase(), role: body.role, status: 'active', created_at: new Date().toISOString(), last_sign_in_at: null, invitation_pending: true };
        db.profiles.push(p); audit(user, 'user.invited', 'profile', p.id, { email: p.email, role: p.role }); save();
        return J({ user: p });
      }
      case 'resend': audit(user, 'user.invitation_resent', 'profile', target.id, { email: target.email }); save(); return J({ ok: true, message: `Demo: a new secure link would be emailed to ${target.email}.` });
      case 'update_role': target.role = body.role; audit(user, 'user.role_changed', 'profile', target.id, { email: target.email, to: body.role }); save(); return J({ ok: true });
      case 'deactivate': if (target.id === user.id) return deny(400, 'You cannot deactivate your own account.'); target.status = 'disabled'; audit(user, 'user.deactivated', 'profile', target.id, { email: target.email }); save(); return J({ ok: true });
      case 'reactivate': target.status = 'active'; audit(user, 'user.reactivated', 'profile', target.id, { email: target.email }); save(); return J({ ok: true });
      case 'delete':
        if (target.status !== 'disabled') return deny(400, 'Deactivate the account first, then delete it.');
        if (String(body.confirm_email).toLowerCase() !== target.email) return deny(400, 'Type the staff member’s email address exactly to confirm deletion.');
        db.profiles = db.profiles.filter((p) => p.id !== target.id); audit(user, 'user.deleted', 'profile', target.id, { email: target.email }); save(); return J({ ok: true });
      default: return deny(400, 'Unknown action.');
    }
  }

  if (name === 'permanent-slide') {
    const s = db.permanent_slides.find((x) => x.id === Number(body.slide_id));
    switch (body.action) {
      case 'list': return J({ slides: db.permanent_slides.map((x) => ({ ...x, image_url: mediaUrl(x.image_path) })) });
      case 'upload_url': { const path = `permanent/slide-${s.id}/${crypto.randomUUID()}`; return J({ upload: signed(path), mime: body.mime }); }
      case 'commit': s.previous_image_path = s.image_path; s.image_path = body.path; if (body.alt_text) s.alt_text = body.alt_text; s.updated_at = new Date().toISOString(); audit(user, 'permanent_slide.image_replaced', 'permanent_slide', s.id, { title: s.title }); save(); return J({ ok: true });
      case 'update_alt': s.alt_text = body.alt_text; save(); return J({ ok: true });
      case 'reset': s.previous_image_path = s.image_path; s.image_path = null; audit(user, 'permanent_slide.reset_to_design', 'permanent_slide', s.id, {}); save(); return J({ ok: true });
      default: return deny(400, 'Unknown action.');
    }
  }

  if (name === 'media-preview') {
    const urls = {};
    for (const id of body.file_ids || []) { const f = db.activity_files.find((x) => x.id === id); if (f) urls[id] = { display: mediaUrl(f.display_path), source: null }; }
    return J({ urls, ttl: 300 });
  }

  if (name === 'media-delete') {
    if (body.activity_id) { const a = db.activities.find((x) => x.id === body.activity_id); db.activities = db.activities.filter((x) => x.id !== body.activity_id); db.activity_files = db.activity_files.filter((f) => f.activity_id !== body.activity_id); audit(user, 'activity.deleted', 'activity', body.activity_id, { title: a?.title }); }
    if (body.file_id) { const f = db.activity_files.find((x) => x.id === body.file_id); db.activity_files = db.activity_files.filter((x) => x.id !== body.file_id); audit(user, 'file.deleted', 'activity_file', body.file_id, { name: f?.original_name }); }
    save();
    return J({ ok: true });
  }

  if (name === 'media-upload') {
    const row = db.activity_files.find((f) => f.id === body.file_id);
    switch (body.action) {
      case 'start': {
        const ext = String(body.name).split('.').pop().toLowerCase();
        const kind = { jpg: 'image', jpeg: 'image', png: 'image', webp: 'image', pdf: 'pdf', mp4: 'video', mov: 'video', webm: 'video' }[ext] || 'office';
        const f = { id: crypto.randomUUID(), activity_id: body.activity_id, original_name: body.name, kind, mime_type: body.mime, size_bytes: body.size, caption: body.caption || null, position: (db.activity_files.filter((x) => x.activity_id === body.activity_id).length + 1) * 10, processing_status: 'uploading', display_path: null, source_path: `originals/${body.activity_id}/${crypto.randomUUID()}.${ext}`, created_at: new Date().toISOString() };
        db.activity_files.push(f); save();
        return J({ file: f, upload: signed(f.source_path) });
      }
      case 'retry': row.processing_status = 'uploading'; row.processing_error = null; save(); return J({ file: row, upload: signed(row.source_path) });
      case 'derivative': row.derivative_path = `display/${row.id}.webp`; return J({ upload: signed(row.derivative_path) });
      case 'complete': case 'reprocess': {
        if (row.kind === 'office') {
          // Demo: pretend the converter produced a PDF (the sample report) after a few seconds.
          Object.assign(row, { processing_status: 'processing', convert_at: Date.now() + 3500 });
        } else {
          const display = row.kind === 'image' && media[row.derivative_path] ? row.derivative_path : row.source_path;
          Object.assign(row, { processing_status: media[display] ? 'ready' : 'failed', processing_error: media[display] ? null : 'The upload did not finish. Press Retry.', display_path: display, display_mime_type: row.kind === 'image' && display !== row.source_path ? 'image/webp' : row.mime_type, page_count: body.meta?.page_count ?? null });
        }
        save();
        return J({ file: row });
      }
      case 'status': {
        const files = (body.file_ids || []).map((id) => db.activity_files.find((f) => f.id === id)).filter(Boolean);
        files.forEach((f) => { if (f.processing_status === 'processing' && Date.now() > f.convert_at) Object.assign(f, { processing_status: 'ready', display_path: 'demo/report', display_mime_type: 'application/pdf', page_count: 2 }); });
        save();
        return J({ files });
      }
      default: return deny(400, 'Unknown action.');
    }
  }
  return deny(404, 'Unknown service.');
}

function signed(path) {
  return { signed_url: `${SUPA}/storage/v1/object/upload/sign/media/${path}?token=demo`, token: 'demo', path };
}

function feed() {
  const now = new Date();
  const live = db.activities
    .map((a) => ({ ...a, activity_files: db.activity_files.filter((f) => f.activity_id === a.id) }))
    .filter((a) => isLive(a, now) && isBatchReady(a.activity_files))
    .sort((a, b) => a.position - b.position)
    .map((a) => ({
      id: a.id, title: a.title, description: a.description || '', event_date: a.event_date, location: a.location || '', duration_seconds: a.duration_seconds,
      items: playableFiles(a.activity_files).map((f) => ({ id: f.id, kind: f.kind, mime: f.display_mime_type || f.mime_type, caption: f.caption || '', page_count: f.page_count, url: mediaUrl(f.display_path) })).filter((i) => i.url),
    }))
    .filter((a) => a.items.length);
  return {
    server_time: now.toISOString(), timezone: 'Africa/Lagos', ttl_seconds: 900, refresh_after_seconds: 20,
    permanent: db.permanent_slides.map((s) => ({ id: s.id, title: s.title, subtitle: s.subtitle, alt_text: s.alt_text, image_url: mediaUrl(s.image_path) })),
    activities: live,
  };
}

// ---------------------------------------------------------------------------------------------
// Upload interception (signed upload URLs) with simulated progress
// ---------------------------------------------------------------------------------------------
// Only signed-upload requests are simulated; every other XHR (e.g. pdf.js) is untouched.
const xhrOpen = XMLHttpRequest.prototype.open;
const xhrSend = XMLHttpRequest.prototype.send;
const xhrAbort = XMLHttpRequest.prototype.abort;
const xhrSetHeader = XMLHttpRequest.prototype.setRequestHeader;
XMLHttpRequest.prototype.open = function (method, url, ...rest) {
  if (String(url).includes('/storage/v1/object/upload/sign/')) { this.__demoUpload = String(url); return; }
  this.__demoUpload = null;
  return xhrOpen.call(this, method, url, ...rest);
};
XMLHttpRequest.prototype.setRequestHeader = function (...a) { if (!this.__demoUpload) return xhrSetHeader.apply(this, a); };
XMLHttpRequest.prototype.abort = function () { if (!this.__demoUpload) return xhrAbort.call(this); this.__demoAborted = true; this.onabort?.(); };
XMLHttpRequest.prototype.send = function (body) {
  if (!this.__demoUpload) return xhrSend.call(this, body);
  const path = decodeURIComponent(new URL(this.__demoUpload).pathname.split('/upload/sign/media/')[1]);
  const file = body instanceof FormData ? [...body.values()].find((v) => v instanceof Blob) : body;
  const total = file?.size || 1;
  const step = Math.max(total / 14, 1);
  let loaded = 0;
  const tick = () => {
    if (this.__demoAborted) return;
    loaded = Math.min(total, loaded + step);
    this.upload.onprogress?.({ lengthComputable: true, loaded, total });
    if (loaded < total) return setTimeout(tick, 90 + Math.random() * 80);
    const done = () => { Object.defineProperty(this, 'status', { value: 200, configurable: true }); this.onload?.(); };
    if (!file) return done();
    // Data URLs (not blob: links) so other preview tabs can display the upload too.
    const reader = new FileReader();
    reader.onload = () => { media[path] = reader.result; done(); };
    reader.onerror = done;
    reader.readAsDataURL(file);
  };
  setTimeout(tick, 120);
};

// ---------------------------------------------------------------------------------------------
// Demo chrome: banner, role switcher, link handling inside the single-file preview
// ---------------------------------------------------------------------------------------------
const inPreviewShell = host !== window;
if (inPreviewShell) {
  globalThis.__nbteNavigate = (path) => host.__nbteDemoHost.go(path);
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="/"]');
    if (!a) return;
    e.preventDefault();
    host.__nbteDemoHost.go(a.getAttribute('href'));
  }, true);
}

function banner() {
  if (PAGE === 'screen') return; // keep the smart screen clean
  const el = document.createElement('div');
  el.id = 'demo-banner';
  const signedIn = db.session && db.profiles.find((p) => p.id === db.session.user.id);
  el.innerHTML = PAGE === 'login'
    ? `<b>Demo preview</b> · sign in with <code>superadmin@nbte.demo</code>, <code>media@nbte.demo</code> or <code>ict@nbte.demo</code> and any password.`
    : PAGE === 'admin'
      ? `<b>Demo</b> · sample accounts, not real people · view as <button data-as="super" ${signedIn?.role === 'super_admin' ? 'class="on"' : ''}>Super Admin</button><button data-as="media" ${signedIn?.role === 'media_team' ? 'class="on"' : ''}>Media Team</button><button data-as="ict" ${signedIn?.role === 'ict_staff' ? 'class="on"' : ''}>ICT Staff</button><button data-reset title="Restore the sample data">↺ Reset</button><a href="/screen" target="_blank" rel="noopener">Open screen ↗</a>`
      : `<b>Demo preview</b> · open: <a href="/screen">Smart screen</a><a href="/admin">Admin portal</a><a href="/login">Staff sign-in</a>`;
  Object.assign(el.style, { position: 'fixed', right: '16px', bottom: '16px', zIndex: 9999, background: 'rgba(3,35,22,.92)', color: '#fff', padding: '8px 14px', borderRadius: '999px', font: '500 12.5px/1.4 "Plus Jakarta Sans", system-ui, sans-serif', boxShadow: '0 10px 30px rgba(0,0,0,.25)', display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center', maxWidth: 'calc(100vw - 24px)' });
  const style = document.createElement('style');
  style.textContent = '#demo-banner code{background:rgba(255,255,255,.12);padding:1px 6px;border-radius:6px;font-size:12px}#demo-banner button{font:inherit;border:1px solid rgba(255,255,255,.25);background:rgba(255,255,255,.08);color:#fff;border-radius:999px;padding:3px 10px;cursor:pointer}#demo-banner button:hover{background:rgba(209,166,70,.35)}#demo-banner a{color:#fff;text-decoration:none;border:1px solid rgba(255,255,255,.25);background:rgba(255,255,255,.08);border-radius:999px;padding:3px 10px}#demo-banner a:hover{background:rgba(209,166,70,.35)}#demo-banner button.on{background:#D1A646;color:#05311F;border-color:#D1A646}';
  document.head.append(style);
  document.body.append(el);
  el.querySelectorAll('[data-as]').forEach((b) => b.addEventListener('click', () => {
    db.session = sessionFor(db.profiles.find((p) => p.id === USERS[b.dataset.as].id) || USERS[b.dataset.as]);
    save();
    location.hash = '#/dashboard';
    location.reload();
  }));
  el.querySelector('[data-reset]')?.addEventListener('click', () => {
    const fresh = seed();
    Object.keys(db).forEach((k) => delete db[k]);
    Object.assign(db, fresh, { session: sessionFor(USERS.super) });
    save();
    location.reload();
  });
}

// Admin page in the demo starts signed in as the Super Administrator so it opens straight away.
if (PAGE === 'admin' && !db.session) { db.session = sessionFor(USERS.super); save(); }
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', banner);
else banner();
