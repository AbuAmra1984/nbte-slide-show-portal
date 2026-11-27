// In-memory Supabase (REST + Auth + Storage signed uploads) and Netlify Function mocks for e2e tests.
// Role rules here MIRROR the real functions; the real enforcement is proven by tests/unit + supabase/tests.
export const PROJECT = 'https://testproj.supabase.co';
export const STORAGE_KEY = 'sb-testproj-auth-token';

export const USERS = {
  super: { id: '11111111-1111-4111-8111-111111111111', email: 'sa@nbte.example', full_name: 'Hauwa Sani', role: 'super_admin' },
  media: { id: '22222222-2222-4222-8222-222222222222', email: 'media@nbte.example', full_name: 'Tunde Adeyemi', role: 'media_team' },
};

export function session(user) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return {
    access_token: `tok-${user.role}`, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp,
    user: { id: user.id, email: user.email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} },
  };
}

export function createBackend({ feed } = {}) {
  const now = Date.now();
  const iso = (d) => new Date(now + d * 864e5).toISOString();
  const db = {
    profiles: Object.values(USERS).map((u) => ({ ...u, status: 'active', created_at: iso(-30), updated_at: iso(-30) })),
    activities: [
      { id: 'a0000000-0000-4000-8000-000000000001', title: 'Executive Secretary receives delegation on polytechnic accreditation', description: 'Review of the 2027 accreditation calendar.', event_date: '2026-11-20', location: 'NBTE Headquarters, Kaduna', duration_seconds: 8, state: 'published', starts_at: null, expires_at: null, position: 10, created_at: iso(-3), updated_at: iso(-1) },
      { id: 'a0000000-0000-4000-8000-000000000002', title: 'Board meeting: quarterly report', description: 'Highlights from the quarter.', event_date: '2026-11-24', location: '', duration_seconds: 6, state: 'published', starts_at: iso(2), expires_at: null, position: 20, created_at: iso(-2), updated_at: iso(-2) },
      { id: 'a0000000-0000-4000-8000-000000000003', title: 'TVET skills fair (draft)', description: '', event_date: '2026-12-02', location: 'Abuja', duration_seconds: 8, state: 'draft', starts_at: null, expires_at: null, position: 30, created_at: iso(-1), updated_at: iso(0) },
    ],
    activity_files: [
      { id: 'f0000000-0000-4000-8000-000000000001', activity_id: 'a0000000-0000-4000-8000-000000000001', original_name: 'opening.jpg', kind: 'image', mime_type: 'image/jpeg', size_bytes: 110641, caption: 'Opening remarks', position: 10, processing_status: 'ready', display_path: 'd/1.webp' },
      { id: 'f0000000-0000-4000-8000-000000000002', activity_id: 'a0000000-0000-4000-8000-000000000001', original_name: 'delegation.jpg', kind: 'image', mime_type: 'image/jpeg', size_bytes: 54395, caption: '', position: 20, processing_status: 'ready', display_path: 'd/2.webp' },
      { id: 'f0000000-0000-4000-8000-000000000003', activity_id: 'a0000000-0000-4000-8000-000000000002', original_name: 'report.pdf', kind: 'pdf', mime_type: 'application/pdf', size_bytes: 2204, caption: '', position: 10, processing_status: 'ready', display_path: 'd/3.pdf', page_count: 2 },
    ],
    permanent_slides: [
      { id: 1, title: 'Welcome to NBTE', subtitle: 'National Board for Technical Education', image_path: 'p/1.png', alt_text: 'NBTE headquarters', updated_at: iso(-5) },
      { id: 2, title: 'Promoting Quality Technical Education', subtitle: '', image_path: null, alt_text: '', updated_at: iso(-5) },
    ],
    audit_log: [{ id: 1, actor_email: 'sa@nbte.example', action: 'activity.published', entity_type: 'activity', entity_id: 'a1', details: { title: 'Executive Secretary receives delegation' }, created_at: iso(-1) }],
    calls: [],
    uploads: [],
    failOnce: new Set(['fake.png']),
  };

  const userByToken = (req) => {
    const t = (req.headers()['authorization'] || '').replace('Bearer ', '');
    return Object.values(USERS).find((u) => `tok-${u.role}` === t);
  };

  function parseFilters(url) {
    const fs = [];
    for (const [k, v] of url.searchParams) {
      if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
      const m = /^(eq|in)\.(.*)$/.exec(v);
      if (!m) continue;
      if (m[1] === 'eq') fs.push((r) => String(r[k]) === m[2]);
      else { const list = m[2].replace(/^\(|\)$/g, '').split(',').map((s) => s.replace(/"/g, '')); fs.push((r) => list.includes(String(r[k]))); }
    }
    return fs;
  }

  async function rest(route) {
    const req = route.request();
    const url = new URL(req.url());
    const user = userByToken(req);
    const accept = req.headers()['accept'] || '';
    const single = accept.includes('vnd.pgrst.object');
    const reply = (rows, status = 200) => {
      if (single) return rows.length ? route.fulfill({ status, json: rows[0] }) : route.fulfill({ status: 406, json: { code: 'PGRST116', message: 'no rows' } });
      return route.fulfill({ status, json: rows });
    };
    if (url.pathname.startsWith('/rest/v1/rpc/')) {
      const body = req.postDataJSON();
      if (!user) return route.fulfill({ status: 401, json: { message: 'no' } });
      if (url.pathname.endsWith('reorder_activities')) body.ordered_ids.forEach((id, i) => { const a = db.activities.find((x) => x.id === id); if (a) a.position = (i + 1) * 10; });
      if (url.pathname.endsWith('reorder_activity_files')) body.ordered_ids.forEach((id, i) => { const f = db.activity_files.find((x) => x.id === id); if (f) f.position = (i + 1) * 10; });
      return route.fulfill({ status: 204, body: '' });
    }
    const table = url.pathname.split('/').pop();
    if (!user) return reply([]); // RLS: anon sees nothing
    if (table === 'profiles' && user.role !== 'super_admin') {
      // own row only
    }
    let rows = db[table] || [];
    if (table === 'profiles' && user.role !== 'super_admin') rows = rows.filter((r) => r.id === user.id);
    if (table === 'audit_log' && user.role !== 'super_admin') rows = [];
    const filters = parseFilters(url);
    const method = req.method();
    if (method === 'GET' || method === 'HEAD') {
      let out = rows.filter((r) => filters.every((f) => f(r)));
      const order = url.searchParams.get('order');
      if (order) { const [col, dir] = order.split('.'); out = [...out].sort((a, b) => (a[col] > b[col] ? 1 : -1) * (dir === 'desc' ? -1 : 1)); }
      if (table === 'activities' && (url.searchParams.get('select') || '').includes('activity_files')) {
        out = out.map((a) => ({ ...a, activity_files: db.activity_files.filter((f) => f.activity_id === a.id) }));
      }
      return reply(out);
    }
    if (method === 'POST') {
      const body = req.postDataJSON();
      const row = { id: crypto.randomUUID(), position: (db.activities.length + 1) * 10, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...body };
      db[table].push(row);
      return reply([row], 201);
    }
    if (method === 'PATCH') {
      const body = req.postDataJSON();
      const hit = rows.filter((r) => filters.every((f) => f(r)));
      hit.forEach((r) => Object.assign(r, body, { updated_at: new Date().toISOString() }));
      return reply(hit);
    }
    return route.fulfill({ status: 405, json: {} });
  }

  async function auth(route) {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname.endsWith('/token')) {
      const { email, password } = req.postDataJSON();
      const u = Object.values(USERS).find((x) => x.email === email);
      if (!u || password !== 'Correct-Horse-9') return route.fulfill({ status: 400, json: { error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials', code: 'invalid_credentials' } });
      return route.fulfill({ json: session(u) });
    }
    if (url.pathname.endsWith('/logout')) return route.fulfill({ status: 204, body: '' });
    if (url.pathname.endsWith('/user')) {
      const u = userByToken(req);
      return u ? route.fulfill({ json: session(u).user }) : route.fulfill({ status: 401, json: {} });
    }
    if (url.pathname.endsWith('/recover')) return route.fulfill({ json: {} });
    return route.fulfill({ json: {} });
  }

  const previewFor = (f) => ({ display: f.kind === 'pdf' ? '/__fixtures/report.pdf' : f.original_name?.includes('portrait') ? '/__fixtures/portrait.jpg' : '/__fixtures/landscape.jpg', source: null });

  async function fn(route) {
    const req = route.request();
    const url = new URL(req.url());
    const name = url.pathname.replace('/api/', '');
    const user = userByToken(req);
    const body = req.method() === 'POST' ? req.postDataJSON() : {};
    db.calls.push({ name, body, role: user?.role || 'anon' });
    const deny = (s, m) => route.fulfill({ status: s, json: { error: m } });

    if (name === 'config') return route.fulfill({ json: { configured: true, supabaseUrl: PROJECT, supabasePublishableKey: 'sb_publishable_test', uploadMb: 50, maxVideoSeconds: 180, maxFilesPerBatch: 40, converterEnabled: true, timezone: 'Africa/Lagos' } });
    if (name === 'screen-feed') return route.fulfill({ json: feed() });
    if (!user) return deny(401, 'Please sign in again.');

    if (name === 'admin-users' || name === 'permanent-slide') {
      if (user.role !== 'super_admin') return deny(403, 'You do not have permission to do that.');
    }
    if (name === 'admin-users') {
      if (body.action === 'list') return route.fulfill({ json: { users: db.profiles.map((p) => ({ ...p, last_sign_in_at: p.invited ? null : new Date().toISOString(), invitation_pending: Boolean(p.invited) })) } });
      if (body.action === 'invite') {
        if (!['media_team', 'ict_staff'].includes(body.role)) return deny(400, 'Choose either Media Team or ICT Staff.');
        db.profiles.push({ id: crypto.randomUUID(), full_name: body.full_name, email: body.email, role: body.role, status: 'active', invited: true });
        return route.fulfill({ json: { user: {} } });
      }
      return route.fulfill({ json: { ok: true } });
    }
    if (name === 'permanent-slide') {
      if (body.action === 'list') return route.fulfill({ json: { slides: db.permanent_slides.map((s) => ({ ...s, image_url: s.image_path ? '/__fixtures/building.png' : null })) } });
      return route.fulfill({ json: { ok: true } });
    }
    if (name === 'media-preview') {
      const urls = {};
      for (const id of body.file_ids) { const f = db.activity_files.find((x) => x.id === id); if (f) urls[id] = previewFor(f); }
      return route.fulfill({ json: { urls } });
    }
    if (name === 'media-delete') {
      if (body.activity_id) db.activities = db.activities.filter((a) => a.id !== body.activity_id);
      if (body.file_id) db.activity_files = db.activity_files.filter((f) => f.id !== body.file_id);
      return route.fulfill({ json: { ok: true } });
    }
    if (name === 'media-upload') {
      const signed = (path) => ({ signed_url: `${PROJECT}/storage/v1/object/upload/sign/media/${path}?token=t`, token: 't', path });
      if (body.action === 'start') {
        const ext = body.name.split('.').pop().toLowerCase();
        const kind = { jpg: 'image', jpeg: 'image', png: 'image', webp: 'image', pdf: 'pdf', mp4: 'video', mov: 'video', webm: 'video' }[ext] || 'office';
        const row = { id: crypto.randomUUID(), activity_id: body.activity_id, original_name: body.name, kind, mime_type: body.mime, size_bytes: body.size, caption: null, position: (db.activity_files.length + 1) * 10, processing_status: 'uploading', display_path: null };
        db.activity_files.push(row);
        return route.fulfill({ json: { file: row, upload: signed(`originals/${row.id}.${ext}`) } });
      }
      const row = db.activity_files.find((f) => f.id === body.file_id);
      if (body.action === 'retry') { row.processing_status = 'uploading'; row.processing_error = null; return route.fulfill({ json: { file: row, upload: signed(`originals/${row.id}`) } }); }
      if (body.action === 'derivative') return route.fulfill({ json: { upload: signed(`display/${row.id}.webp`) } });
      if (body.action === 'complete') {
        if (db.failOnce.has(row.original_name)) {
          db.failOnce.delete(row.original_name);
          Object.assign(row, { processing_status: 'failed', processing_error: 'The file content does not match its type. Please re-export it and upload again.' });
        } else if (row.kind === 'office') {
          Object.assign(row, { processing_status: 'processing', convertAt: Date.now() + 2500 });
        } else Object.assign(row, { processing_status: 'ready', display_path: `d/${row.id}` });
        return route.fulfill({ json: { file: row } });
      }
      if (body.action === 'status') {
        const files = body.file_ids.map((id) => db.activity_files.find((f) => f.id === id)).filter(Boolean);
        files.forEach((f) => { if (f.processing_status === 'processing' && Date.now() > f.convertAt) Object.assign(f, { processing_status: 'ready', display_path: `d/${f.id}.pdf`, page_count: 2 }); });
        return route.fulfill({ json: { files } });
      }
    }
    return deny(404, 'unknown');
  }

  async function storage(route) {
    const req = route.request();
    db.uploads.push({ url: req.url(), apikey: req.headers()['apikey'], authorization: req.headers()['authorization'] });
    await new Promise((r) => setTimeout(r, 250));
    return route.fulfill({ json: { Key: 'ok' } });
  }

  async function install(context) {
    await context.route(`${PROJECT}/rest/v1/**`, rest);
    await context.route(`${PROJECT}/auth/v1/**`, auth);
    await context.route(`${PROJECT}/storage/v1/**`, storage);
    await context.route('**/api/**', fn);
  }

  return { db, install };
}
