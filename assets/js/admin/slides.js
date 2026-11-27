// Permanent slides 1 & 2 — Super Administrator may replace the IMAGE only. Positions/titles are fixed.
import { icon } from '../lib/icons.js';
import { esc, toast, confirmDialog, withBusy, relativeTime } from '../lib/ui.js';
import { api } from '../lib/api.js';
import { loadConfig } from '../lib/config.js';
import { classifyFile } from '../../../shared/media-policy.js';
import { skeletonRows } from './shared.js';

export async function renderSlides(ctx, _m, view) {
  ctx.setCrumbs('Administration', 'Permanent slides');
  view.innerHTML = `
    <div class="page-head"><div><h1>Permanent slides</h1><p>These two slides always open the slideshow, in this order. You can replace their photographs; their position can never change.</p></div></div>
    <div class="slides-grid" id="grid">${skeletonRows(2)}</div>`;
  const grid = view.querySelector('#grid');

  async function load() {
    try {
      const { slides } = await api('/api/permanent-slide', { action: 'list' });
      grid.innerHTML = slides.map(card).join('');
      slides.forEach(bind);
    } catch (err) {
      grid.innerHTML = `<div class="panel"><div class="empty"><h3>Could not load slides</h3><p>${esc(err.message)}</p></div></div>`;
    }
  }

  function card(s) {
    return `
      <article class="panel slide-card" data-slide="${s.id}">
        <div class="slide-preview">
          <span class="pos">Slide ${s.id} · fixed position</span>
          ${s.image_url ? `<img src="${esc(s.image_url)}" alt="${esc(s.alt_text || s.title)}">` : `<div class="designed"><small>Designed slide (no photo)</small><b>${esc(s.title)}</b></div>`}
        </div>
        <div class="slide-body">
          <h3>${esc(s.title)}</h3>
          <div class="lock-note">${icon('shield')} Title and position are locked. ${s.updated_at ? `Updated ${esc(relativeTime(s.updated_at))}.` : ''}</div>
          <label class="field"><span>Image description (for accessibility)</span><input class="input" data-alt maxlength="200" value="${esc(s.alt_text || '')}" placeholder="e.g. NBTE headquarters building in Kaduna"></label>
          <div class="page-actions">
            <label class="btn btn-primary" style="position:relative">${icon('upload')} Replace photo<input type="file" accept="image/jpeg,image/png,image/webp" data-file style="position:absolute;inset:0;opacity:0;cursor:pointer"></label>
            <button class="btn" data-save-alt data-busy="Saving…">Save description</button>
            ${s.image_url ? `<button class="btn btn-ghost" data-reset>Use designed slide</button>` : ''}
          </div>
          <div class="progress" data-progress hidden><span></span></div>
        </div>
      </article>`;
  }

  function bind(s) {
    const el = grid.querySelector(`[data-slide="${s.id}"]`);
    const alt = el.querySelector('[data-alt]');
    el.querySelector('[data-save-alt]').addEventListener('click', (e) =>
      withBusy(e.currentTarget, async () => {
        try {
          await api('/api/permanent-slide', { action: 'update_alt', slide_id: s.id, alt_text: alt.value.trim() });
          toast('Description saved.');
        } catch (err) { toast(err.message, { type: 'error' }); }
      }));
    el.querySelector('[data-reset]')?.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Use the designed slide?', message: 'The photograph will be removed from the screen (the previous image is kept for restoring).', confirmLabel: 'Use designed slide' });
      if (!ok) return;
      try { await api('/api/permanent-slide', { action: 'reset', slide_id: s.id }); toast('Slide reset.'); load(); } catch (err) { toast(err.message, { type: 'error' }); }
    });
    el.querySelector('[data-file]').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      const cfg = await loadConfig();
      const check = classifyFile({ name: file.name, mime: file.type, size: file.size }, { uploadMb: Math.min(cfg.uploadMb || 50, 25) });
      if (!check.ok || check.kind !== 'image') return toast(check.reason || 'Choose a JPEG, PNG or WEBP image.', { type: 'error' });
      const bar = el.querySelector('[data-progress]');
      bar.hidden = false;
      try {
        const { upload, mime } = await api('/api/permanent-slide', { action: 'upload_url', slide_id: s.id, name: file.name, mime: check.mime, size: file.size });
        await new Promise((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('PUT', upload.signed_url);
          if (cfg.supabasePublishableKey) xhr.setRequestHeader('apikey', cfg.supabasePublishableKey);
          xhr.upload.onprogress = (ev) => ev.lengthComputable && (bar.firstElementChild.style.width = `${(ev.loaded / ev.total) * 100}%`);
          xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error('The upload failed. Please try again.')));
          xhr.onerror = () => reject(new Error('Connection lost during upload.'));
          const form = new FormData();
          form.append('cacheControl', '3600');
          form.append('', new File([file], file.name, { type: mime }));
          xhr.send(form);
        });
        await api('/api/permanent-slide', { action: 'commit', slide_id: s.id, path: upload.path, alt_text: alt.value.trim() || null });
        toast(`Slide ${s.id} photo replaced. The screen updates within a few minutes.`);
        load();
      } catch (err) {
        bar.hidden = true;
        toast(err.message, { type: 'error' });
      }
    });
  }

  await load();
}
