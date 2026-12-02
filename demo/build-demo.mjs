// Builds the OFFLINE DEMO preview (never deployed as the real portal):
//   dist-demo/            multi-page demo site (drag onto https://app.netlify.com/drop for a temporary link)
//   dist-demo/../NBTE-Portal-Preview.html   one self-contained file with every page as a tab
import { build } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const PAGES = ['index', 'screen', 'login', 'admin'];
const png = (f) => `data:image/png;base64,${readFileSync(join(ROOT, 'public/img', f)).toString('base64')}`;
const logo = png('nbte-logo-256.png');
const logoLarge = png('nbte-logo.png');
const favicon = png('favicon-64.png');

// Inject the demo backend before each page's own module script.
const demoInject = (inline) => ({
  name: 'nbte-demo-inject',
  transformIndexHtml: { order: 'pre', handler(html) {
    let out = html.replace('<script type="module" src="/assets/js/pages/', '<script type="module" src="/demo/install.js"></script>\n  <script type="module" src="/assets/js/pages/');
    out = out.replace('<title>', '<title>[Demo] ');
    if (inline) out = out.replaceAll('/img/nbte-logo-256.png', logo).replaceAll('/img/nbte-logo.png', logoLarge).replaceAll('/img/favicon-64.png', favicon).replaceAll('/img/favicon-192.png', favicon);
    return out;
  } },
  transform(code, id) {
    if (inline && /assets\/js\/.*\.js$/.test(id) && code.includes('/img/nbte-logo')) return code.replaceAll('/img/nbte-logo.png', logoLarge).replaceAll('/img/nbte-logo-256.png', logo);
    return null;
  },
});

// 1) Multi-page demo site
rmSync(join(ROOT, 'dist-demo'), { recursive: true, force: true });
await build({
  root: ROOT, configFile: false, logLevel: 'warn', appType: 'mpa', publicDir: 'public',
  plugins: [demoInject(false)],
  build: { outDir: 'dist-demo', emptyOutDir: true, rollupOptions: { input: Object.fromEntries(PAGES.map((p) => [p, join(ROOT, `${p}.html`)])) } },
});
writeFileSync(join(ROOT, 'dist-demo/_redirects'), '/login  /login.html  200\n/admin  /admin.html  200\n/screen /screen.html 200\n');
// Folder copies so /admin, /login and /screen work on ANY static host, even without rewrite rules.
for (const p of ['admin', 'login', 'screen']) {
  mkdirSync(join(ROOT, 'dist-demo', p), { recursive: true });
  writeFileSync(join(ROOT, 'dist-demo', p, 'index.html'), readFileSync(join(ROOT, 'dist-demo', `${p}.html`)));
}

if (process.argv.includes('--site-only')) {
  console.log('Demo site built: dist-demo/');
  process.exit(0);
}

// 2) Single-file pages, then one preview shell with tabs
const tmp = join(ROOT, '.demo-single');
rmSync(tmp, { recursive: true, force: true });
const pages = {};
for (const p of PAGES) {
  await build({
    root: ROOT, configFile: false, logLevel: 'warn', publicDir: false,
    // Pages that never render PDFs skip the (large) pdf.js engine to keep the preview file small.
    resolve: ['index', 'login'].includes(p) ? { alias: { 'pdfjs-dist/build/pdf.worker.min.mjs': join(ROOT, 'demo/empty-pdf-worker.js') } } : {},
    plugins: [demoInject(true), viteSingleFile({ removeViteModuleLoader: true })],
    build: { outDir: join(tmp, p), emptyOutDir: true, assetsInlineLimit: 100_000_000, chunkSizeWarningLimit: 100_000, rollupOptions: { input: join(ROOT, `${p}.html`) } },
  });
  pages[p] = readFileSync(join(tmp, p, `${p}.html`)).toString('base64');
}
rmSync(tmp, { recursive: true, force: true });

const shell = readFileSync(join(ROOT, 'demo/preview-shell.html'), 'utf8')
  .replaceAll('__LOGO__', favicon)
  .replace('/*__PAGES__*/', `const PAGES = ${JSON.stringify(pages)};`);
writeFileSync(join(ROOT, 'NBTE-Portal-Preview.html'), shell);
console.log('Demo built: dist-demo/ and NBTE-Portal-Preview.html');
