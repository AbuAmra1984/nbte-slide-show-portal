// Tiny static server for dist/ + fixture media, used by the e2e tests (API calls are mocked in Playwright).
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.pdf': 'application/pdf', '.mp4': 'video/mp4', '.mov': 'video/mp4', '.json': 'application/json' };
const ROUTES = { '/': '/index.html', '/login': '/login.html', '/admin': '/admin.html', '/screen': '/screen.html' };

export function startServer({ dist, fixtures, port = 0 }) {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    let base = dist;
    let p = ROUTES[url.pathname] || (url.pathname.startsWith('/admin/') ? '/admin.html' : url.pathname);
    if (p.startsWith('/__fixtures/')) { base = fixtures; p = p.slice('/__fixtures'.length); }
    const file = normalize(join(base, p));
    if (!file.startsWith(base)) { res.writeHead(403).end(); return; }
    try {
      const info = await stat(file);
      const body = await readFile(file);
      const type = TYPES[extname(file)] || 'application/octet-stream';
      const range = req.headers.range && /bytes=(\d+)-(\d*)/.exec(req.headers.range);
      if (range) {
        const start = Number(range[1]); const end = range[2] ? Number(range[2]) : info.size - 1;
        res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${start}-${end}/${info.size}`, 'accept-ranges': 'bytes', 'content-length': end - start + 1 });
        res.end(body.subarray(start, end + 1)); return;
      }
      res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': info.size });
      res.end(body);
    } catch { res.writeHead(404).end('not found'); }
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, origin: `http://127.0.0.1:${server.address().port}` })));
}
