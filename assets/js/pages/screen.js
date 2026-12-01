// Public smart-screen player.
// Order: permanent slide 1 → permanent slide 2 → every published, in-schedule batch (each batch's
// files in order) → repeat. Media comes from short-lived signed URLs issued by /api/screen-feed.
import { icon } from '../lib/icons.js';
import { esc } from '../lib/ui.js';
import { lagosParts, formatEventDate } from '../../../shared/schedule.js';
import { openPdf, renderPage } from '../screen/pdf.js';

const FALLBACK_FEED = {
  permanent: [
    { id: 1, title: 'Welcome to NBTE', subtitle: 'National Board for Technical Education', image_url: null },
    { id: 2, title: 'Promoting Quality Technical Education', subtitle: 'Skills · Standards · National Development', image_url: null },
  ],
  activities: [],
  refresh_after_seconds: 120,
};
const PERMANENT_SECONDS = 10;
const IDLE_MS = 3500;
const VIDEO_STALL_MS = 20000;

const el = {
  screen: document.getElementById('screen'),
  stage: document.getElementById('stage'),
  layers: [...document.querySelectorAll('.stage-layer')],
  loading: document.getElementById('stage-loading'),
  caption: document.getElementById('caption-inner'),
  count: document.getElementById('caption-count'),
  bar: document.getElementById('item-progress-bar'),
  dots: document.getElementById('dots'),
  controls: document.getElementById('controls'),
  connection: document.getElementById('connection'),
  connectionText: document.getElementById('connection-text'),
  time: document.getElementById('clock-time'),
  sec: document.getElementById('clock-sec'),
  weekday: document.getElementById('clock-weekday'),
  date: document.getElementById('clock-date'),
};

const state = {
  feed: FALLBACK_FEED,
  playlist: [],
  index: 0,
  page: 1, // for PDFs
  paused: false,
  muted: true,
  clockOffset: 0,
  token: 0, // increments on every navigation so stale async work is discarded
  timer: { duration: 0, elapsed: 0, last: 0, running: false, onDone: null },
  video: null,
  activeLayer: 0,
  refreshTimer: null,
  failures: new Map(),
};

// ------------------------------------------------------------------------------------------
// Feed
// ------------------------------------------------------------------------------------------
async function fetchFeed() {
  const started = Date.now();
  try {
    const res = await fetch('/api/screen-feed', { cache: 'no-store', headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(String(res.status));
    const feed = await res.json();
    const rtt = Date.now() - started;
    if (feed.server_time) state.clockOffset = new Date(feed.server_time).getTime() + rtt / 2 - Date.now();
    setConnection(true);
    return feed;
  } catch {
    setConnection(false);
    return null;
  }
}

function setConnection(ok) {
  el.connection.hidden = ok;
  if (!ok) el.connectionText.textContent = state.playlist.length ? 'Offline — retrying' : 'Connecting…';
}

function buildPlaylist(feed) {
  const items = [];
  for (const slide of feed.permanent || []) items.push({ type: 'permanent', key: `p${slide.id}`, slide });
  for (const activity of feed.activities || []) {
    const total = activity.items.length;
    activity.items.forEach((item, i) => items.push({ type: 'media', key: item.id, activity, item, position: i + 1, total }));
  }
  return items;
}

async function refresh({ initial = false } = {}) {
  const feed = await fetchFeed();
  if (feed) {
    const currentKey = state.playlist[state.index]?.key;
    state.feed = feed;
    state.playlist = buildPlaylist(feed);
    state.failures.clear();
    const found = state.playlist.findIndex((p) => p.key === currentKey);
    if (found >= 0) state.index = found;
    else if (state.index >= state.playlist.length) state.index = 0;
  } else if (initial) {
    state.playlist = buildPlaylist(FALLBACK_FEED);
  }
  renderDots();
  clearTimeout(state.refreshTimer);
  const next = feed ? (feed.refresh_after_seconds || 300) * 1000 : 30000;
  state.refreshTimer = setTimeout(() => refresh(), next);
}

// ------------------------------------------------------------------------------------------
// Timer (pausable, drives the progress bar)
// ------------------------------------------------------------------------------------------
function startTimer(seconds, onDone) {
  state.timer = { duration: seconds * 1000, elapsed: 0, last: performance.now(), running: !state.paused, onDone };
}
function tick(now) {
  const t = state.timer;
  if (state.video) {
    const v = state.video;
    if (v.duration && Number.isFinite(v.duration)) el.bar.style.width = `${(v.currentTime / v.duration) * 100}%`;
  } else if (t.duration) {
    if (t.running && !state.paused) {
      t.elapsed += now - t.last;
      if (t.elapsed >= t.duration && t.onDone) {
        const done = t.onDone;
        t.onDone = null;
        done();
      }
    }
    el.bar.style.width = `${Math.min(100, (t.elapsed / t.duration) * 100)}%`;
  }
  t.last = now;
  requestAnimationFrame(tick);
}

// ------------------------------------------------------------------------------------------
// Rendering
// ------------------------------------------------------------------------------------------
function nextLayer() {
  return el.layers[(state.activeLayer + 1) % 2];
}
function swapLayers(layer) {
  el.layers.forEach((l) => l.classList.toggle('is-active', l === layer));
  state.activeLayer = el.layers.indexOf(layer);
  // Clear the old layer after the cross-fade so videos stop and memory is released.
  const old = el.layers[(state.activeLayer + 1) % 2];
  setTimeout(() => {
    if (!old.classList.contains('is-active')) {
      old.querySelectorAll('video').forEach((v) => { v.pause(); v.removeAttribute('src'); v.load(); });
      old.innerHTML = '';
    }
  }, 1000);
}
function setLoading(on) {
  el.loading.classList.toggle('is-visible', on);
}

function stageBox() {
  const r = el.stage.getBoundingClientRect();
  const pad = Math.max(16, r.width * 0.02);
  return { width: Math.max(100, r.width - pad * 2), height: Math.max(100, r.height - pad * 2) };
}

function renderCaption(entry) {
  if (entry.type === 'permanent') {
    const s = entry.slide;
    el.caption.innerHTML = `
      <div class="cap-eyebrow">${s.id === 1 ? 'Welcome' : 'Our mission'}</div>
      <h1 class="cap-title">${esc(s.title)}</h1>
      <p class="cap-text">${esc(s.subtitle || '')}</p>
      <div class="cap-meta"><span class="chip chip-gold">${icon('sparkle')} National Board for Technical Education</span></div>
      ${upNext()}`;
    el.count.innerHTML = `<span>Featured</span><span>${s.id} / 2</span>`;
    return;
  }
  const a = entry.activity;
  const date = formatEventDate(a.event_date);
  const pageInfo = entry.pages > 1 ? ` · page ${state.page} of ${entry.pages}` : '';
  el.caption.innerHTML = `
    <div class="cap-eyebrow">Board activity</div>
    <h1 class="cap-title">${esc(a.title)}</h1>
    <div class="cap-meta">
      ${date ? `<span class="chip">${icon('calendar')} ${esc(date)}</span>` : ''}
      ${a.location ? `<span class="chip">${icon('pin')} ${esc(a.location)}</span>` : ''}
    </div>
    ${a.description ? `<p class="cap-text">${esc(a.description)}</p>` : ''}
    ${entry.item.caption ? `<p class="cap-item">“${esc(entry.item.caption)}”</p>` : ''}`;
  el.count.innerHTML = `<span>Item ${entry.position} of ${entry.total}${pageInfo}</span><span>${esc(kindLabel(entry.item.kind))}</span>`;
}

function upNext() {
  const list = (state.feed.activities || []).slice(0, 4);
  if (!list.length) return '';
  return `<div class="up-next"><div class="up-next-label">On screen today</div><ol>${list
    .map((a, i) => `<li><span class="n">${String(i + 1).padStart(2, '0')}</span><span class="t">${esc(a.title)}</span></li>`)
    .join('')}</ol></div>`;
}

function kindLabel(kind) {
  return { image: 'Photo', video: 'Video', pdf: 'Document', office: 'Presentation' }[kind] || '';
}

function renderDots() {
  const max = 40;
  const list = state.playlist.slice(0, max);
  el.dots.innerHTML = list
    .map((p, i) => `<i class="${p.type === 'permanent' ? 'is-fixed' : ''} ${i === state.index ? 'is-current' : ''}"></i>`)
    .join('');
}

function heroArt(slide) {
  const title = slide.id === 2
    ? 'Promoting <em>Quality</em> Technical Education'
    : 'Welcome to <em>NBTE</em>';
  return `
    <div class="hero-art">
      <div class="grid-lines"></div>
      <div class="ring r1"></div><div class="ring r2"></div><div class="ring r3"></div>
      <div class="hero-content">
        <img class="hero-logo" src="/img/nbte-logo.png" alt="NBTE logo">
        <span class="hero-eyebrow">National Board for Technical Education</span>
        <h2 class="hero-title">${title}</h2>
        <div class="hero-rule"></div>
        <p class="hero-sub">${esc(slide.subtitle || '')}</p>
      </div>
    </div>`;
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => (img.decode ? img.decode().catch(() => {}).then(() => resolve(img)) : resolve(img));
    img.onerror = () => reject(new Error('image'));
    img.src = url;
  });
}

async function show(index, { page = 1 } = {}) {
  if (!state.playlist.length) return;
  const token = ++state.token;
  state.index = (index + state.playlist.length) % state.playlist.length;
  state.page = page;
  state.video = null;
  const entry = state.playlist[state.index];
  const layer = nextLayer();
  el.bar.style.width = '0%';
  renderDots();

  // Alternate the caption side between batches on wide screens for visual rhythm.
  const batchIndex = entry.type === 'media' ? state.feed.activities.indexOf(entry.activity) : -1;
  el.screen.dataset.caption = batchIndex >= 0 && batchIndex % 2 === 1 ? 'left' : 'right';

  try {
    if (entry.type === 'permanent') {
      if (entry.slide.image_url) {
        const img = await loadImage(entry.slide.image_url);
        if (token !== state.token) return;
        img.alt = entry.slide.alt_text || entry.slide.title;
        img.className = 'kenburns';
        layer.innerHTML = `<div class="media-backdrop" style="background-image:url('${cssUrl(entry.slide.image_url)}')"></div><div class="media-frame"></div>`;
        layer.querySelector('.media-frame').append(img);
      } else {
        layer.innerHTML = heroArt(entry.slide);
      }
      layer.style.setProperty('--kb-duration', `${PERMANENT_SECONDS + 1}s`);
      renderCaption(entry);
      swapLayers(layer);
      startTimer(PERMANENT_SECONDS, () => next());
      return;
    }

    const { item, activity } = entry;
    const seconds = activity.duration_seconds || 8;
    setLoading(true);

    if (item.kind === 'image') {
      const img = await loadImage(item.url);
      if (token !== state.token) return;
      img.alt = item.caption || activity.title;
      img.className = 'kenburns';
      layer.style.setProperty('--kb-duration', `${seconds + 1}s`);
      layer.innerHTML = `<div class="media-backdrop" style="background-image:url('${cssUrl(item.url)}')"></div><div class="media-frame"></div>`;
      layer.querySelector('.media-frame').append(img);
      finish(entry, layer);
      startTimer(seconds, () => next());
      preloadNext();
    } else if (item.kind === 'video') {
      const video = document.createElement('video');
      video.playsInline = true;
      video.muted = state.muted;
      video.preload = 'auto';
      video.setAttribute('disablepictureinpicture', '');
      video.src = item.url;
      layer.innerHTML = '<div class="media-frame"></div>';
      layer.querySelector('.media-frame').append(video);
      await new Promise((resolve, reject) => {
        video.addEventListener('loadeddata', resolve, { once: true });
        video.addEventListener('error', () => reject(new Error('video')), { once: true });
        setTimeout(() => reject(new Error('video timeout')), VIDEO_STALL_MS);
      });
      if (token !== state.token) return;
      state.video = video;
      finish(entry, layer);
      state.timer = { duration: 0, elapsed: 0, last: performance.now(), running: false, onDone: null };
      video.addEventListener('ended', () => token === state.token && next(), { once: true });
      video.addEventListener('error', () => token === state.token && fail(entry), { once: true });
      watchStall(video, token, entry);
      if (!state.paused) await video.play().catch(() => { video.muted = true; state.muted = true; updateControls(); return video.play().catch(() => {}); });
    } else {
      // pdf / converted office document: one slide per page
      const doc = await openPdf(item.url, item.id);
      if (token !== state.token) return;
      entry.pages = doc.numPages;
      const pageNo = Math.min(Math.max(1, page === -1 ? doc.numPages : page), doc.numPages);
      state.page = pageNo;
      const canvas = await renderPage(doc, pageNo, stageBox());
      if (token !== state.token) return;
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', `${activity.title} — page ${pageNo}`);
      layer.innerHTML = '<div class="media-frame"></div>';
      layer.querySelector('.media-frame').append(canvas);
      finish(entry, layer);
      startTimer(seconds, () => (pageNo < doc.numPages ? show(state.index, { page: pageNo + 1 }) : next()));
    }
  } catch {
    if (token === state.token) fail(entry);
  }
}

function finish(entry, layer) {
  setLoading(false);
  renderCaption(entry);
  swapLayers(layer);
}

function watchStall(video, token, entry) {
  let lastTime = -1;
  let stalledFor = 0;
  const iv = setInterval(() => {
    if (token !== state.token) return clearInterval(iv);
    if (state.paused) return;
    if (video.currentTime === lastTime) stalledFor += 1000;
    else stalledFor = 0;
    lastTime = video.currentTime;
    if (stalledFor >= VIDEO_STALL_MS) {
      clearInterval(iv);
      fail(entry);
    }
  }, 1000);
}

/** A missing/deleted/unplayable item never freezes the screen: skip it and move on. */
function fail(entry) {
  setLoading(false);
  const n = (state.failures.get(entry.key) || 0) + 1;
  state.failures.set(entry.key, n);
  // Signed URL may have expired — fetch a fresh feed in the background.
  if (n === 1) refresh();
  const allFailing = state.playlist.every((p) => p.type === 'permanent' || (state.failures.get(p.key) || 0) > 0);
  setTimeout(() => next(), allFailing ? 1500 : 400);
}

function preloadNext() {
  const nxt = state.playlist[(state.index + 1) % state.playlist.length];
  if (nxt?.type === 'media' && nxt.item.kind === 'image') loadImage(nxt.item.url).catch(() => {});
  if (nxt?.type === 'permanent' && nxt.slide.image_url) loadImage(nxt.slide.image_url).catch(() => {});
}

function cssUrl(u) {
  return String(u).replace(/['"\\()\s]/g, (c) => encodeURIComponent(c));
}

// ------------------------------------------------------------------------------------------
// Navigation & controls
// ------------------------------------------------------------------------------------------
function next() {
  const entry = state.playlist[state.index];
  if (entry?.type === 'media' && (entry.item.kind === 'pdf' || entry.item.kind === 'office') && entry.pages && state.page < entry.pages) {
    return show(state.index, { page: state.page + 1 });
  }
  return show(state.index + 1);
}
function prev() {
  const entry = state.playlist[state.index];
  if (entry?.type === 'media' && (entry.item.kind === 'pdf' || entry.item.kind === 'office') && state.page > 1) {
    return show(state.index, { page: state.page - 1 });
  }
  const before = state.playlist[(state.index - 1 + state.playlist.length) % state.playlist.length];
  const lastPage = before?.type === 'media' && (before.item.kind === 'pdf' || before.item.kind === 'office') ? -1 : 1;
  return show(state.index - 1, { page: lastPage });
}
function restart() {
  show(0);
}
function togglePause() {
  state.paused = !state.paused;
  state.timer.running = !state.paused;
  state.timer.last = performance.now();
  if (state.video) state.paused ? state.video.pause() : state.video.play().catch(() => {});
  updateControls();
}
function toggleMute() {
  state.muted = !state.muted;
  if (state.video) state.video.muted = state.muted;
  updateControls();
}
async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
  } catch {
    /* not supported (e.g. iOS Safari) */
  }
}

function updateControls() {
  const btn = (a) => el.controls.querySelector(`[data-action="${a}"]`);
  btn('prev').innerHTML = icon('prev');
  btn('next').innerHTML = icon('next');
  btn('restart').innerHTML = icon('restart');
  btn('toggle').innerHTML = icon(state.paused ? 'play' : 'pause');
  btn('toggle').setAttribute('aria-label', state.paused ? 'Play (Space)' : 'Pause (Space)');
  btn('mute').innerHTML = icon(state.muted ? 'mute' : 'volume');
  btn('mute').setAttribute('aria-label', state.muted ? 'Unmute (M)' : 'Mute (M)');
  btn('mute').classList.toggle('is-on', !state.muted);
  const fs = Boolean(document.fullscreenElement);
  btn('fullscreen').innerHTML = icon(fs ? 'shrink' : 'expand');
  btn('fullscreen').setAttribute('aria-label', fs ? 'Exit full screen (F)' : 'Full screen (F)');
}

const ACTIONS = { prev, next, restart, toggle: togglePause, mute: toggleMute, fullscreen: toggleFullscreen };
el.controls.addEventListener('click', (e) => {
  const b = e.target.closest('[data-action]');
  if (b) ACTIONS[b.dataset.action]();
  wake();
});
document.addEventListener('keydown', (e) => {
  const map = { ArrowRight: next, ArrowLeft: prev, ' ': togglePause, k: togglePause, r: restart, m: toggleMute, f: toggleFullscreen, Home: restart };
  const fn = map[e.key] || map[e.key.toLowerCase?.()];
  if (fn) {
    e.preventDefault();
    fn();
    wake();
  }
});
document.addEventListener('fullscreenchange', updateControls);

// Reveal controls on pointer movement / touch; hide (and hide cursor) when idle.
let idleTimer;
function wake() {
  el.screen.classList.remove('is-idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => el.screen.classList.add('is-idle'), IDLE_MS);
}
['pointermove', 'pointerdown', 'touchstart'].forEach((ev) => document.addEventListener(ev, wake, { passive: true }));

// Swipe on touch screens
let touchX = null;
el.stage.addEventListener('touchstart', (e) => (touchX = e.touches[0].clientX), { passive: true });
el.stage.addEventListener('touchend', (e) => {
  if (touchX === null) return;
  const dx = e.changedTouches[0].clientX - touchX;
  if (Math.abs(dx) > 50) (dx < 0 ? next : prev)();
  touchX = null;
});

// ------------------------------------------------------------------------------------------
// Clock (Africa/Lagos, corrected for device clock drift using server time)
// ------------------------------------------------------------------------------------------
function updateClock() {
  const p = lagosParts(new Date(Date.now() + state.clockOffset));
  el.time.textContent = p.time.replace(/\s?(am|pm)$/i, (m) => m.toUpperCase());
  el.sec.textContent = p.seconds;
  el.weekday.textContent = p.weekday;
  el.date.textContent = p.date;
}

// Keep the display awake on kiosks that support it.
async function keepAwake() {
  try {
    if ('wakeLock' in navigator && document.visibilityState === 'visible') await navigator.wakeLock.request('screen');
  } catch {
    /* optional */
  }
}
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && keepAwake());

// Re-render PDFs crisply when the screen is resized (e.g. entering full screen).
let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const entry = state.playlist[state.index];
    if (entry?.type === 'media' && (entry.item.kind === 'pdf' || entry.item.kind === 'office')) show(state.index, { page: state.page });
  }, 400);
});

// ------------------------------------------------------------------------------------------
async function boot() {
  updateControls();
  updateClock();
  setInterval(updateClock, 1000);
  requestAnimationFrame(tick);
  wake();
  keepAwake();
  await refresh({ initial: true });
  show(0);
}
boot();

// Exposed for automated acceptance tests only.
window.__nbteScreen = { state, next, prev, restart, togglePause, toggleMute };
