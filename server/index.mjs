// Self-hosted server for the NBTE Slide Show Portal (use on an NBTE server instead of Netlify).
// - Serves the built website from dist/ (or STATIC_DIR) with the same routes and security headers
// - Runs the existing Netlify Functions unchanged at the same URLs (/api/*, /.netlify/functions/*)
// Start:  node --env-file=.env server/index.mjs      (Node.js 22+)
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const STATIC_DIR = resolve(ROOT, process.env.STATIC_DIR || 'dist');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1'; // keep behind Nginx; set 0.0.0.0 only if you know why
const TRUST_PROXY = process.env.TRUST_PROXY !== 'false';
const MAX_BODY = 256 * 1024; // function requests are small JSON; uploads go straight to Supabase Storage

// ---------------------------------------------------------------------------------------------
// Functions: same handlers Netlify runs, mounted at the same paths.
// ---------------------------------------------------------------------------------------------
const FUNCTIONS = {
  '/api/config': 'config',
  '/api/admin-users': 'admin-users',
  '/api/media-upload': 'media-upload',
  '/api/media-delete': 'media-delete',
  '/api/media-preview': 'media-preview',
  '/api/permanent-slide': 'permanent-slide',
  '/api/screen-feed': 'screen-feed',
  '/.netlify/functions/create-user': 'create-user',
  '/.netlify/functions/convert-document-background': 'convert-document-background',
};
const BACKGROUND = new Set(['convert-document-background']);
const handlers = new Map();
async function loadHandler(name) {
  if (!handlers.has(name)) handlers.set(name, (await import(join(ROOT, 'netlify/functions', `${name}.mjs`))).default);
  return handlers.get(name);
}

// ---------------------------------------------------------------------------------------------
// Static files & headers (mirrors netlify.toml)
// ---------------------------------------------------------------------------------------------
const ROUTES = { '/login': '/login.html', '/admin': '/admin.html', '/screen': '/screen.html', '/': '/index.html' };
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2', '.pdf': 'application/pdf',
  '.mp4': 'video/mp4', '.txt': 'text/plain; charset=utf-8',
};
function supabaseOrigins() {
  const list = ['https://*.supabase.co'];
  try {
    if (process.env.SUPABASE_URL) list.push(new URL(process.env.SUPABASE_URL).origin);
  } catch { /* ignore */ }
  return [...new Set(list)];
}
const SB = supabaseOrigins().join(' ');
const WSS = supabaseOrigins().map((o) => o.replace(/^https:/, 'wss:')).join(' ');
const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com", `img-src 'self' data: blob: ${SB}`, `media-src 'self' blob: data: ${SB}`,
  `connect-src 'self' ${SB} ${WSS}`, "worker-src 'self' blob:", "frame-ancestors 'none'", "base-uri 'self'",
  "form-action 'self'", "object-src 'none'",
].join('; ');
const BASE_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'content-security-policy': CSP,
  'x-frame-options': 'DENY',
};

async function serveStatic(req, res, pathname) {
  let p = ROUTES[pathname] || (pathname.startsWith('/admin/') ? '/admin.html' : pathname);
  const file = normalize(join(STATIC_DIR, decodeURIComponent(p)));
  if (!file.startsWith(STATIC_DIR)) return send(res, 403, 'Forbidden');
  let info;
  try {
    info = await stat(file);
    if (info.isDirectory()) return serveStatic(req, res, `${pathname.replace(/\/$/, '')}/index.html`);
  } catch {
    return send(res, 404, 'Not found');
  }
  const headers = { ...BASE_HEADERS, 'content-type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream' };
  if (p.startsWith('/assets/')) headers['cache-control'] = 'public, max-age=31536000, immutable';
  else if (/^\/(admin|login)/.test(p)) Object.assign(headers, { 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' });
  else headers['cache-control'] = 'public, max-age=300';
  if (/^\/(admin|login|screen)/.test(p)) headers['x-robots-tag'] = 'noindex, nofollow';
  headers['content-length'] = info.size;
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  res.end(await readFile(file));
}

function send(res, status, text) {
  res.writeHead(status, { ...BASE_HEADERS, 'content-type': 'text/plain; charset=utf-8' });
  res.end(text);
}

// ---------------------------------------------------------------------------------------------
async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw Object.assign(new Error('too large'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function publicUrl(req) {
  const proto = TRUST_PROXY ? (req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim() : 'http';
  const host = TRUST_PROXY ? (req.headers['x-forwarded-host'] || req.headers.host) : req.headers.host;
  return new URL(req.url, `${proto}://${host || `localhost:${PORT}`}`);
}

async function runFunction(req, res, url, name) {
  const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await readBody(req);
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
  // Internal calls (e.g. starting a background conversion) must reach THIS server, not the public URL.
  const request = new Request(url, { method: req.method, headers, body });
  const handler = await loadHandler(name);
  if (BACKGROUND.has(name)) {
    // Netlify background-function behaviour: answer 202 immediately, keep working.
    res.writeHead(202, { 'cache-control': 'no-store' }).end();
    handler(request, {}).catch((err) => console.error(`[${name}]`, err));
    return;
  }
  const response = await handler(request, {});
  const out = { ...BASE_HEADERS };
  response.headers.forEach((v, k) => (out[k] = v));
  res.writeHead(response.status, out);
  res.end(Buffer.from(await response.arrayBuffer()));
}

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  try {
    const url = publicUrl(req);
    if (url.pathname === '/healthz') return send(res, 200, 'ok');
    const fn = FUNCTIONS[url.pathname];
    if (fn) await runFunction(req, res, url, fn);
    else if (['GET', 'HEAD'].includes(req.method)) await serveStatic(req, res, url.pathname);
    else send(res, 405, 'Method not allowed');
  } catch (err) {
    console.error('[server]', err?.stack || err);
    if (!res.headersSent) send(res, err?.status || 500, err?.status === 413 ? 'Request too large' : 'Server error');
  } finally {
    if (process.env.LOG_REQUESTS !== 'false') console.log(`${new Date().toISOString()} ${req.method} ${req.url} ${res.statusCode} ${Date.now() - started}ms`);
  }
});

// The background conversion is triggered by fetching our own /.netlify/functions/... URL. Behind a
// reverse proxy that request would leave the server; route it to localhost instead.
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url;
  if (href && href.includes('/.netlify/functions/')) {
    const u = new URL(href);
    return realFetch(`http://127.0.0.1:${PORT}${u.pathname}${u.search}`, init);
  }
  return realFetch(input, init);
};

server.listen(PORT, HOST, () => {
  console.log(`NBTE Slide Show Portal listening on http://${HOST}:${PORT} (static: ${STATIC_DIR})`);
  if (!process.env.SUPABASE_URL && STATIC_DIR.endsWith('dist')) console.warn('Warning: SUPABASE_URL is not set — staff features will not work until .env is configured.');
});

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => server.close(() => process.exit(0)));
