// Minimal in-memory stand-in for the service-role Supabase client used by the functions.
export function createFakeSupabase({ users = [], profiles = [], activities = [], files = [], slides = [] } = {}) {
  const tables = {
    profiles: [...profiles],
    activities: [...activities],
    activity_files: [...files],
    permanent_slides: slides.length ? [...slides] : [
      { id: 1, title: 'Welcome to NBTE', subtitle: 'National Board for Technical Education', image_path: null, alt_text: null },
      { id: 2, title: 'Promoting Quality Technical Education', subtitle: '', image_path: null, alt_text: null },
    ],
    audit_log: [],
  };
  const authUsers = new Map(users.map((u) => [u.id, { ...u }]));
  const tokens = new Map(users.filter((u) => u.token).map((u) => [u.token, u.id]));
  const objects = new Map(); // path -> Uint8Array
  const sent = [];

  class Query {
    constructor(table) { this.table = table; this.filters = []; this.op = 'select'; this.payload = null; this.mode = null; this.countHead = false; this.orders = []; this.lim = null; }
    select(cols, opts) { this.cols = cols || ''; if (this.op === 'select') this.op = 'select'; if (opts?.head) this.countHead = true; this.returning = true; return this; }
    eq(c, v) { this.filters.push((r) => r[c] === v); return this; }
    in(c, vs) { this.filters.push((r) => vs.includes(r[c])); return this; }
    ilike(c, v) { this.filters.push((r) => String(r[c] ?? '').toLowerCase() === String(v).toLowerCase()); return this; }
    or() { return this; }
    order(c, o = {}) { this.orders.push([c, o.ascending !== false]); return this; }
    limit(n) { this.lim = n; return this; }
    maybeSingle() { this.mode = 'maybe'; return this; }
    single() { this.mode = 'one'; return this; }
    insert(p) { this.op = 'insert'; this.payload = p; return this; }
    upsert(p) { this.op = 'upsert'; this.payload = p; return this; }
    update(p) { this.op = 'update'; this.payload = p; return this; }
    delete() { this.op = 'delete'; return this; }
    then(res, rej) { return Promise.resolve(this.exec()).then(res, rej); }
    exec() {
      const rows = tables[this.table];
      const match = () => rows.filter((r) => this.filters.every((f) => f(r)));
      let out;
      if (this.op === 'insert') { const list = [].concat(this.payload).map((p) => ({ created_at: new Date().toISOString(), ...p })); rows.push(...list); out = list; }
      else if (this.op === 'upsert') { const p = this.payload; const i = rows.findIndex((r) => r.id === p.id); if (i >= 0) rows[i] = { ...rows[i], ...p }; else rows.push(p); out = [p]; }
      else if (this.op === 'update') { out = match(); out.forEach((r) => Object.assign(r, this.payload)); }
      else if (this.op === 'delete') { out = match(); tables[this.table] = rows.filter((r) => !out.includes(r)); }
      else { out = match(); for (const [c, asc] of this.orders) out = [...out].sort((a, b) => (a[c] > b[c] ? 1 : -1) * (asc ? 1 : -1)); if (this.lim) out = out.slice(0, this.lim);
        if (this.table === 'activities' && this.cols.includes('activity_files(')) out = out.map((a) => ({ ...a, activity_files: tables.activity_files.filter((f) => f.activity_id === a.id) })); }
      if (this.countHead) return { data: null, count: out.length, error: null };
      if (this.mode === 'maybe') return { data: out[0] ?? null, error: null };
      if (this.mode === 'one') return out.length === 1 ? { data: out[0], error: null } : { data: null, error: { message: 'not single' } };
      return { data: out, error: null };
    }
  }

  const client = {
    tables, objects, sent, authUsers,
    from(table) {
      return new Query(table);
    },
    auth: {
      async getUser(token) { const id = tokens.get(token); return id ? { data: { user: authUsers.get(id) }, error: null } : { data: { user: null }, error: { message: 'invalid' } }; },
      async resetPasswordForEmail(email, opts) { sent.push({ type: 'reset', email, opts }); return { error: null }; },
      admin: {
        async inviteUserByEmail(email, opts) {
          if ([...authUsers.values()].some((u) => u.email === email && u.last_sign_in_at)) return { data: null, error: { message: 'already registered' } };
          const existing = [...authUsers.values()].find((u) => u.email === email);
          const user = existing || { id: crypto.randomUUID(), email, last_sign_in_at: null };
          authUsers.set(user.id, user);
          sent.push({ type: 'invite', email, opts });
          return { data: { user }, error: null };
        },
        async listUsers() { return { data: { users: [...authUsers.values()] }, error: null }; },
        async getUserById(id) { return { data: { user: authUsers.get(id) }, error: null }; },
        async updateUserById(id, attrs) { Object.assign(authUsers.get(id), attrs); return { data: {}, error: null }; },
        async deleteUser(id) { authUsers.delete(id); tables.profiles = tables.profiles.filter((p) => p.id !== id); return { error: null }; },
      },
    },
    storage: {
      from() {
        return {
          async createSignedUploadUrl(path) { return { data: { signedUrl: `https://fake.storage/upload/${path}?token=t`, token: 't', path }, error: null }; },
          async createSignedUrl(path) { return objects.has(path) ? { data: { signedUrl: `https://fake.storage/object/${path}` }, error: null } : { data: { signedUrl: `https://fake.storage/object/${path}` }, error: null }; },
          async createSignedUrls(paths) { return { data: paths.map((p) => ({ path: p, signedUrl: `https://fake.storage/object/${p}?exp=1`, error: null })), error: null }; },
          async remove(paths) { paths.forEach((p) => objects.delete(p)); return { error: null }; },
          async upload(path, bytes) { objects.set(path, bytes); return { error: null }; },
        };
      },
    },
  };
  return client;
}

/** fetch() replacement that serves objects from the fake storage (used by readHead). */
export function fakeFetch(client, extra = async () => null) {
  return async (url, opts = {}) => {
    const u = String(url);
    const custom = await extra(u, opts);
    if (custom) return custom;
    const m = /https:\/\/fake\.storage\/object\/([^?]+)/.exec(u);
    if (m) {
      const bytes = client.objects.get(decodeURIComponent(m[1]));
      if (!bytes) return new Response('missing', { status: 404 });
      return new Response(bytes.slice(0, 64), { status: 206 });
    }
    if (u.includes('/.netlify/functions/convert-document-background')) return new Response(null, { status: 202 });
    return new Response('unexpected fetch ' + u, { status: 500 });
  };
}

export function req(path, { method = 'POST', token, body } = {}) {
  return new Request(`https://portal.test${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: method === 'GET' ? undefined : JSON.stringify(body || {}),
  });
}
