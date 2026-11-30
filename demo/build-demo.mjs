// Builds the OFFLINE DEMO preview (never deployed as the real portal):
//   dist-demo/            multi-page demo site (drag onto https://app.netlify.com/drop for a temporary link)
//   dist-demo/../NBTE-Portal-Preview.html   one self-contained file with every page as a tab
import { build } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const PAGES = ['index', 'screen', 'login', 'admin'];
const logo = `data:image/svg+xml;base64,${readFileSync(join(ROOT, 'public/img/nbte-mark.svg')).toString('base64')}`;

// Inject the demo backend before each page's own module script.
const demoInject = (inline) => ({
  name: 'nbte-demo-inject',
  transformIndexHtml: { order: 'pre', handler(html) {
    let out = html.replace('<script type="module" src="/assets/js/pages/', '<script type="module" src="/demo/install.js"></script>\n  <script type="module" src="/assets/js/pages/');
    out = out.replace('<title>', '<title>[Demo] ');
    if (inline) out = out.replaceAll('/img/nbte-mark.svg', logo).replaceAll('/favicon.svg', logo);
    return out;
  } },
  transform(code, id) {
    if (inline && /assets\/js\/.*\.js$/.test(id) && code.includes('/img/nbte-mark.svg')) return code.replaceAll('/img/nbte-mark.svg', logo);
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
  .replaceAll('__LOGO__', logo)
  .replace('/*__PAGES__*/', `const PAGES = ${JSON.stringify(pages)};`);
writeFileSync(join(ROOT, 'NBTE-Portal-Preview.html'), shell);
console.log('Demo built: dist-demo/ and NBTE-Portal-Preview.html');
