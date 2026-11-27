import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Multi-page build: each route is a static HTML entry. Netlify serves /login, /admin, /screen
// via redirects in netlify.toml. Only PUBLIC config reaches the browser (fetched from /api/config).
export default defineConfig({
  appType: 'mpa',
  publicDir: 'public',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2020',
    rollupOptions: {
      input: {
        index: resolve(import.meta.dirname, 'index.html'),
        login: resolve(import.meta.dirname, 'login.html'),
        admin: resolve(import.meta.dirname, 'admin.html'),
        screen: resolve(import.meta.dirname, 'screen.html'),
      },
    },
  },
  server: { port: 5173 },
});
