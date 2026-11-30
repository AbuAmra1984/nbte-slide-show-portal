// Admin shell: session guard, role-aware navigation and a tiny hash router.
// NOTE: hiding a menu item is only cosmetic — every privileged action is enforced by RLS and
// by the Netlify Functions, which re-check the caller's role server-side.
import { getSupabase } from '../lib/supabase.js';
import { navigate } from '../lib/nav.js';
import { loadConfig } from '../lib/config.js';
import { icon } from '../lib/icons.js';
import { $, $$, esc, toast } from '../lib/ui.js';
import { ROLE_LABELS, can } from '../../../shared/roles.js';
import { lagosParts } from '../../../shared/schedule.js';
import { renderDashboard } from '../admin/dashboard.js';
import { renderActivities } from '../admin/activities.js';
import { renderEditor } from '../admin/editor.js';
import { renderUsers } from '../admin/users.js';
import { renderSlides } from '../admin/slides.js';
import { renderAudit } from '../admin/audit.js';

const view = $('#view');
let cleanup = null;

function decorateIcons(root = document) {
  $$('[data-icon]', root).forEach((el) => {
    if (el.dataset.decorated) return;
    el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon));
    el.dataset.decorated = '1';
  });
  $$('[data-icon-inline]', root).forEach((el) => (el.innerHTML = icon(el.dataset.iconInline, { size: 14 })));
}

function initials(name = '') {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '•';
}

function setCrumbs(...parts) {
  $('#crumbs').innerHTML = parts
    .map((p, i) => (i === parts.length - 1 ? `<b>${esc(p)}</b>` : `<span>${esc(p)}</span><span aria-hidden="true">/</span>`))
    .join('');
  document.title = `${parts[parts.length - 1]} · NBTE Slide Show Portal`;
}

async function boot() {
  let sb;
  try {
    sb = await getSupabase();
  } catch {
    navigate('/login');
    return;
  }
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    navigate(`/login?next=${encodeURIComponent('/admin' + location.hash)}`);
    return;
  }
  const { data: profile } = await sb.from('profiles').select('id, full_name, email, role, status').eq('id', session.user.id).maybeSingle();
  if (!profile || profile.status !== 'active') {
    await sb.auth.signOut();
    navigate('/login?reason=expired');
    return;
  }

  sb.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') navigate('/login?reason=signed-out');
  });

  const cfg = await loadConfig();
  const ctx = { sb, profile, cfg, setCrumbs, go: (h) => (location.hash = h), decorateIcons };

  // Role-aware navigation
  if (!can.manageUsers(profile.role)) $$('[data-super]').forEach((el) => el.remove());
  $('#who-name').textContent = profile.full_name || profile.email;
  $('#who-role').textContent = ROLE_LABELS[profile.role];
  $('#avatar').textContent = initials(profile.full_name || profile.email);
  decorateIcons();

  $('#signout').addEventListener('click', async () => {
    await sb.auth.signOut();
  });
  const shell = $('#shell');
  $('#menu').addEventListener('click', () => shell.classList.add('nav-open'));
  $('#scrim').addEventListener('click', () => shell.classList.remove('nav-open'));

  const clock = $('#top-clock');
  const tick = () => {
    const p = lagosParts();
    clock.textContent = `${p.weekday}, ${p.date} · ${p.time.toUpperCase()} WAT`;
  };
  tick();
  setInterval(tick, 15000);

  shell.hidden = false;
  document.body.classList.remove('is-booting');
  window.addEventListener('hashchange', () => route(ctx));
  route(ctx);
}

const ROUTES = [
  { re: /^#\/?(dashboard)?$/, nav: 'dashboard', render: renderDashboard },
  { re: /^#\/activities$/, nav: 'activities', render: renderActivities },
  { re: /^#\/activities\/new$/, nav: 'new', render: (ctx, _m, v) => renderEditor(ctx, null, v) },
  { re: /^#\/activities\/([0-9a-f-]{36})$/, nav: 'activities', render: (ctx, m, v) => renderEditor(ctx, m[1], v) },
  { re: /^#\/users$/, nav: 'users', render: renderUsers, guard: (p) => can.manageUsers(p.role) },
  { re: /^#\/slides$/, nav: 'slides', render: renderSlides, guard: (p) => can.managePermanentSlides(p.role) },
  { re: /^#\/audit$/, nav: 'audit', render: renderAudit, guard: (p) => can.viewAudit(p.role) },
];

async function route(ctx) {
  const hash = location.hash || '#/dashboard';
  const match = ROUTES.map((r) => ({ r, m: hash.match(r.re) })).find((x) => x.m);
  $('#shell').classList.remove('nav-open');
  if (typeof cleanup === 'function') cleanup();
  cleanup = null;
  if (!match) return ctx.go('#/dashboard');
  if (match.r.guard && !match.r.guard(ctx.profile)) {
    toast('That area is only available to the Super Administrator.', { type: 'error' });
    return ctx.go('#/dashboard');
  }
  $$('.side-nav a').forEach((a) => a.classList.toggle('is-active', a.dataset.nav === match.r.nav));
  view.innerHTML = '';
  view.style.animation = 'none';
  void view.offsetWidth;
  view.style.animation = '';
  try {
    cleanup = await match.r.render(ctx, match.m, view);
  } catch (err) {
    console.error(err);
    view.innerHTML = `<div class="panel"><div class="empty"><div class="empty-art">${icon('x')}</div><h3>This page could not load</h3><p>Check your connection and try again.</p><button class="btn btn-primary" id="reload-view">Reload</button></div></div>`;
    $('#reload-view').addEventListener('click', () => location.reload());
  }
  view.focus({ preventScroll: true });
  window.scrollTo({ top: 0 });
}

boot();
