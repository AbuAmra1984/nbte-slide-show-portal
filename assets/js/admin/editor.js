// Activity editor: details, schedule, publishing state and the media batch.
import Sortable from 'sortablejs';
import { icon } from '../lib/icons.js';
import { esc, toast, confirmDialog, withBusy, relativeTime } from '../lib/ui.js';
import { api, friendlyDbError } from '../lib/api.js';
import { UploadQueue, STAGE_LABEL } from './upload.js';
import { ACCEPT_ATTRIBUTE, formatBytes, DEFAULT_LIMITS } from '../../../shared/media-policy.js';
import { lagosLocalToIso, isoToLagosLocal, formatEventDate, scheduleStatus } from '../../../shared/schedule.js';
import { statusBadge, kindIcon, previewUrls, emptyState } from './shared.js';

const FILE_COLS = 'id, activity_id, original_name, kind, mime_type, size_bytes, caption, position, processing_status, processing_error, page_count, media_seconds, display_path';

export async function renderEditor(ctx, activityId, view) {
  let activity = null;
  let rows = [];
  let urls = {};
  let dirty = false;
  let sortable = null;
  const cfg = ctx.cfg;

  if (activityId) {
    const { data, error } = await ctx.sb.from('activities').select('*').eq('id', activityId).maybeSingle();
    if (error || !data) {
      ctx.setCrumbs('Content', 'Activities', 'Not found');
      view.innerHTML = `<div class="panel">${emptyState({ ico: 'search', title: 'Activity not found', text: 'It may have been deleted by a colleague.', action: '<a class="btn btn-primary" href="#/activities">Back to activities</a>' })}</div>`;
      return;
    }
    activity = data;
    await loadFiles();
  }
  ctx.setCrumbs('Content', 'Activities', activity ? activity.title : 'New activity');

  const v = activity || { title: '', description: '', event_date: new Date().toISOString().slice(0, 10), location: '', duration_seconds: DEFAULT_LIMITS.defaultDurationSeconds, state: 'draft', starts_at: null, expires_at: null };

  view.innerHTML = `
    <div class="page-head">
      <div>
        <h1>${activity ? 'Edit activity' : 'New activity'}</h1>
        <p>${activity ? `${statusBadge(activity)} <span style="margin-left:6px">Last saved ${esc(relativeTime(activity.updated_at))}</span>` : 'Add the event details, then drop in photos, videos, PDFs or presentations.'}</p>
      </div>
      <div class="page-actions">
        ${activity ? `<button class="btn btn-danger" id="delete">${icon('trash')} Delete</button>` : ''}
        <a class="btn" href="#/activities">Cancel</a>
        <button class="btn btn-primary" id="save" data-busy="Saving…">${icon('check')} Save activity</button>
      </div>
    </div>

    <div class="editor">
      <div style="display:grid;gap:20px;min-width:0">
        <form class="panel" id="details" novalidate>
          <div class="panel-head"><div><h2>Activity details</h2><p>Shown in the caption panel beside each item on the screen.</p></div></div>
          <div class="panel-body form-grid">
            <label class="field full"><span>Title *</span><input class="input" name="title" maxlength="160" required value="${esc(v.title)}" placeholder="e.g. Executive Secretary receives delegation from…"></label>
            <label class="field full"><span>Short story</span><textarea class="textarea" name="description" maxlength="900" placeholder="One or two sentences describing the event.">${esc(v.description || '')}</textarea><small><span id="desc-count">0</span>/900 · Keep it brief so it reads well from across the room.</small></label>
            <label class="field"><span>Event date *</span><input class="input" type="date" name="event_date" required value="${esc(v.event_date || '')}"></label>
            <label class="field"><span>Location <small>(optional)</small></span><input class="input" name="location" maxlength="120" value="${esc(v.location || '')}" placeholder="e.g. NBTE Headquarters, Kaduna"></label>
            <label class="field"><span>Seconds per item</span><input class="input" type="number" name="duration_seconds" min="3" max="120" step="1" value="${v.duration_seconds}"><small>3–120 s for photos and document pages. Videos play to the end.</small></label>
            <div class="field"><span class="field-label">Schedule (West Africa Time)</span>
              <div style="display:grid;gap:8px">
                <label class="field"><small>Show from</small><input class="input" type="datetime-local" name="starts_at" value="${esc(isoToLagosLocal(v.starts_at))}"></label>
                <label class="field"><small>Hide after</small><input class="input" type="datetime-local" name="expires_at" value="${esc(isoToLagosLocal(v.expires_at))}"></label>
              </div>
            </div>
          </div>
        </form>

        <section class="panel">
          <div class="panel-head"><div><h2>Media batch</h2><p>Plays in this order. Drag to reorder; add an optional caption to any item.</p></div><span class="hint" id="file-count"></span></div>
          <div class="panel-body">
            <label class="dropzone" id="dropzone">
              <input type="file" multiple accept="${ACCEPT_ATTRIBUTE}" id="picker" aria-label="Choose files to upload">
              <div class="dz-ico">${icon('upload')}</div>
              <strong>Drop files here or click to browse</strong>
              <p>Up to ${cfg.uploadMb || 50} MB per file · videos up to ${cfg.maxVideoSeconds || 180} seconds · ${cfg.maxFilesPerBatch || 40} files per batch</p>
              <div class="formats">${['JPEG', 'PNG', 'WEBP', 'PDF', 'MP4', 'MOV', 'WEBM', 'DOC', 'DOCX', 'PPT', 'PPTX'].map((f) => `<span>${f}</span>`).join('')}</div>
            </label>
            ${cfg.converterEnabled ? '' : '<p class="hint" style="margin-top:10px">Word and PowerPoint conversion is not switched on yet — export those files to PDF before uploading, or ask ICT to enable the converter.</p>'}
            <ul class="files" id="files"></ul>
            <div class="upload-summary" id="summary" hidden></div>
          </div>
        </section>
      </div>

      <div class="side-stack">
        <section class="panel">
          <div class="panel-head"><div><h2>Publishing</h2><p>Only published items inside their schedule reach the screen.</p></div></div>
          <div class="panel-body state-pick" id="states">
            ${[
              ['draft', 'Draft', 'Private. Keep working on it.'],
              ['published', 'Published', 'Shows on the screen during its schedule.'],
              ['unpublished', 'Unpublished', 'Taken off the screen but kept.'],
            ].map(([k, t, d]) => `<label class="state-opt"><input type="radio" name="state" value="${k}" ${v.state === k ? 'checked' : ''}><span><b>${t}</b><small>${d}</small></span></label>`).join('')}
            <p class="hint" id="state-hint"></p>
          </div>
        </section>
        <section class="panel">
          <div class="panel-head"><div><h2>Screen preview</h2><p>How the caption will read</p></div></div>
          <div class="panel-body"><div class="live-preview"><div class="lp-stage" id="lp-stage">${icon('image', { size: 28 })}</div><div class="lp-cap"><div class="e">Board activity</div><div class="h" id="lp-title"></div><div class="m" id="lp-meta"></div></div></div></div>
        </section>
      </div>
    </div>`;

  const form = view.querySelector('#details');
  const filesEl = view.querySelector('#files');

  // --- Upload queue -------------------------------------------------------------------------
  const queue = new UploadQueue({
    activityId: ensureSaved,
    onChange: () => drawFiles(),
  });

  async function loadFiles() {
    const { data } = await ctx.sb.from('activity_files').select(FILE_COLS).eq('activity_id', activity.id).order('position');
    rows = data || [];
    const need = rows.filter((r) => r.processing_status === 'ready' && !urls[r.id]).map((r) => r.id);
    Object.assign(urls, await previewUrls(need));
  }

  /** Activities must exist before files can be attached: save a draft automatically if needed. */
  async function ensureSaved() {
    if (activity) return activity.id;
    const saved = await save({ silent: true, forceDraft: true });
    if (!saved) throw new Error('Add a title and event date first, then retry.');
    return activity.id;
  }

  function entries() {
    // DB rows (in order) + local items that have not produced a row yet.
    const byFileId = new Map(queue.items.filter((i) => i.fileId).map((i) => [i.fileId, i]));
    const list = rows.map((r) => ({ row: byFileId.get(r.id)?.row || r, local: byFileId.get(r.id) || null }));
    for (const i of queue.items) if (!i.fileId || !rows.some((r) => r.id === i.fileId)) list.push({ row: i.row, local: i });
    return list;
  }

  function stageOf(e) {
    if (e.local && e.local.stage !== 'ready') return e.local.stage;
    const s = e.row?.processing_status;
    if (s === 'ready') return 'ready';
    if (s === 'failed') return 'failed';
    if (s === 'processing') return 'processing';
    return e.local ? e.local.stage : 'failed';
  }

  function drawFiles() {
    const list = entries();
    view.querySelector('#file-count').textContent = list.length ? `${list.length} item${list.length === 1 ? '' : 's'}` : '';
    if (!list.length) {
      filesEl.innerHTML = '';
    } else {
      filesEl.innerHTML = list.map(fileRow).join('');
    }
    bindFiles();
    drawSummary(list);
    drawPreview();
    sortable?.destroy();
    sortable = Sortable.create(filesEl, { handle: '.drag', animation: 160, filter: '.is-local', onEnd: saveFileOrder });
  }

  function fileRow(e) {
    const stage = stageOf(e);
    const r = e.row || {};
    const l = e.local;
    const name = r.original_name || l?.name || 'File';
    const kind = r.kind || l?.kind;
    const size = r.size_bytes || l?.size;
    const url = r.id && urls[r.id]?.display;
    const err = (l && stage === 'failed' && l.error) || (stage === 'failed' && r.processing_error) || '';
    const pct = l ? l.progress : 100;
    const indeterminate = stage === 'processing' || stage === 'preparing';
    const pages = r.page_count > 1 ? ` · ${r.page_count} pages` : '';
    const canRetry = stage === 'failed' && !(l && l.permanentError);
    return `
      <li class="file ${stage === 'failed' ? 'is-failed' : ''} ${r.id ? '' : 'is-local'}" data-row="${r.id || ''}" data-key="${l?.key || ''}">
        <button class="drag" aria-label="Drag to reorder" ${r.id ? '' : 'hidden'}>${icon('drag')}</button>
        <div class="file-thumb">${url && kind === 'image' ? `<img src="${esc(url)}" alt="" loading="lazy">` : kindIcon(kind)}</div>
        <div class="file-main">
          <div class="file-name"><b title="${esc(name)}">${esc(name)}</b><small>${esc(formatBytes(size))}${pages}</small><span class="stage-chip" data-stage="${stage}">${STAGE_LABEL[stage]}${stage === 'uploading' ? ` ${pct}%` : ''}</span></div>
          ${stage === 'ready' || stage === 'failed' ? '' : `<div class="progress ${indeterminate ? 'is-indeterminate' : ''}"><span style="width:${pct}%"></span></div>`}
          ${err ? `<div class="file-err">${esc(err)}</div>` : ''}
          ${r.id ? `<input class="input file-caption" data-caption placeholder="Optional caption for this item" maxlength="300" value="${esc(r.caption || '')}">` : ''}
        </div>
        <div class="file-actions">
          ${canRetry ? `<button class="btn btn-sm" data-retry>${icon('retry')} Retry</button>` : ''}
          ${url ? `<a class="btn btn-ghost btn-icon btn-sm" href="${esc(url)}" target="_blank" rel="noopener" aria-label="Preview">${icon('eye')}</a>` : ''}
          <button class="btn btn-ghost btn-icon btn-sm" data-remove aria-label="Remove">${icon('trash')}</button>
        </div>
      </li>`;
  }

  function bindFiles() {
    filesEl.querySelectorAll('.file').forEach((li) => {
      const rowId = li.dataset.row;
      const key = li.dataset.key;
      li.querySelector('[data-retry]')?.addEventListener('click', async (ev) => {
        const local = queue.items.find((i) => i.key === key);
        if (local && local.file) return queue.retry(key);
        // No local copy (page was reloaded): ask the server to verify / re-run processing.
        await withBusy(ev.currentTarget, async () => {
          try {
            const { file } = await api('/api/media-upload', { action: 'reprocess', file_id: rowId });
            rows = rows.map((r) => (r.id === rowId ? { ...r, ...file } : r));
            if (file.processing_status === 'processing') pollRow(rowId);
            drawFiles();
          } catch (err) {
            toast(err.message, { type: 'error' });
          }
        });
      });
      li.querySelector('[data-remove]')?.addEventListener('click', () => removeFile(rowId, key));
      const cap = li.querySelector('[data-caption]');
      cap?.addEventListener('change', async () => {
        const { error } = await ctx.sb.from('activity_files').update({ caption: cap.value.trim() || null }).eq('id', rowId);
        if (error) return toast(friendlyDbError(error), { type: 'error' });
        rows = rows.map((r) => (r.id === rowId ? { ...r, caption: cap.value.trim() } : r));
        toast('Caption saved.');
      });
    });
  }

  async function pollRow(id) {
    for (let i = 0; i < 300; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      if (!document.body.contains(filesEl)) return;
      const { data } = await ctx.sb.from('activity_files').select(FILE_COLS).eq('id', id).maybeSingle();
      if (!data) return;
      rows = rows.map((r) => (r.id === id ? data : r));
      if (data.processing_status !== 'processing') return drawFiles();
    }
  }

  function drawSummary(list) {
    const el = view.querySelector('#summary');
    if (!queue.items.length) return (el.hidden = true);
    const stages = list.map(stageOf);
    const done = stages.filter((s) => s === 'ready').length;
    const failed = stages.filter((s) => s === 'failed').length;
    const busy = queue.busy;
    el.hidden = false;
    el.classList.toggle('has-failed', failed > 0 && !busy);
    el.innerHTML = busy
      ? `<span class="spinner"></span><span class="grow">Uploading… ${done} of ${list.length} ready. You can keep editing the details.</span>`
      : failed
        ? `<span class="grow">${failed} file${failed === 1 ? '' : 's'} need attention. Successful files are saved — retry or remove the failed ones.</span><button class="btn btn-sm" id="retry-all">${icon('retry')} Retry all</button>`
        : `<span class="grow">All ${done} file${done === 1 ? '' : 's'} uploaded and ready.</span>`;
    el.querySelector('#retry-all')?.addEventListener('click', () => queue.items.filter((i) => i.stage === 'failed' && !i.permanentError).forEach((i) => queue.retry(i.key)));
    if (wasBusy && !busy && activity) refreshRows();
    wasBusy = busy;
  }

  let wasBusy = false;
  let refreshing = false;
  async function refreshRows() {
    if (refreshing) return;
    refreshing = true;
    await loadFiles();
    // Forget local items that are now fully represented by ready DB rows.
    queue.items = queue.items.filter((i) => !(i.stage === 'ready' && rows.some((r) => r.id === i.fileId)));
    refreshing = false;
    drawFiles();
  }

  async function removeFile(rowId, key) {
    if (!rowId) {
      queue.remove(key);
      return drawFiles();
    }
    const ok = await confirmDialog({ title: 'Remove this file?', message: 'It will be deleted from the batch and from private storage.', confirmLabel: 'Remove', danger: true });
    if (!ok) return;
    try {
      await api('/api/media-delete', { file_id: rowId });
      if (key) queue.remove(key);
      queue.items = queue.items.filter((i) => i.fileId !== rowId);
      rows = rows.filter((r) => r.id !== rowId);
      drawFiles();
      toast('File removed.');
    } catch (err) {
      toast(err.message, { type: 'error' });
    }
  }

  async function saveFileOrder() {
    const ids = [...filesEl.querySelectorAll('.file[data-row]')].map((li) => li.dataset.row).filter(Boolean);
    const { error } = await ctx.sb.rpc('reorder_activity_files', { p_activity_id: activity.id, ordered_ids: ids });
    if (error) return toast(friendlyDbError(error), { type: 'error' });
    rows.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    toast('File order saved.');
  }

  // --- Drop zone ----------------------------------------------------------------------------
  const dz = view.querySelector('#dropzone');
  const picker = view.querySelector('#picker');
  picker.addEventListener('change', () => {
    addFiles(picker.files);
    picker.value = '';
  });
  ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('is-over'); }));
  ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, () => dz.classList.remove('is-over')));
  dz.addEventListener('drop', (e) => {
    e.preventDefault();
    addFiles(e.dataTransfer.files);
  });

  async function addFiles(fileList) {
    const list = [...fileList];
    if (!list.length) return;
    const max = cfg.maxFilesPerBatch || 40;
    if (entries().length + list.length > max) return toast(`A batch can hold up to ${max} files.`, { type: 'error' });
    if (!activity) {
      const ok = await save({ silent: true, forceDraft: true });
      if (!ok) return;
    }
    queue.add(list);
  }

  // --- Details, validation & save ----------------------------------------------------------
  const descCount = view.querySelector('#desc-count');
  function syncCount() { descCount.textContent = form.description.value.length; }
  syncCount();
  form.addEventListener('input', () => {
    dirty = true;
    syncCount();
    drawPreview();
  });
  view.querySelector('#states').addEventListener('change', () => { dirty = true; stateHint(); });

  function stateHint() {
    const state = view.querySelector('[name=state]:checked').value;
    const s = scheduleStatus({ state, starts_at: lagosLocalToIso(form.starts_at.value), expires_at: lagosLocalToIso(form.expires_at.value) });
    view.querySelector('#state-hint').textContent =
      state !== 'published' ? '' : s === 'scheduled' ? 'Will go live automatically at the start time.' : s === 'expired' ? 'The hide-after time has passed, so it will not show.' : 'Will appear on the screen within a few minutes of saving.';
  }
  stateHint();
  form.addEventListener('change', stateHint);

  function values() {
    return {
      title: form.title.value.trim(),
      description: form.description.value.trim() || null,
      event_date: form.event_date.value || null,
      location: form.location.value.trim() || null,
      duration_seconds: Math.round(Number(form.duration_seconds.value)),
      starts_at: lagosLocalToIso(form.starts_at.value),
      expires_at: lagosLocalToIso(form.expires_at.value),
      state: view.querySelector('[name=state]:checked').value,
    };
  }

  function validate(val) {
    form.querySelectorAll('[aria-invalid]').forEach((i) => i.removeAttribute('aria-invalid'));
    const bad = (name, msg) => { form[name].setAttribute('aria-invalid', 'true'); form[name].focus(); toast(msg, { type: 'error' }); return false; };
    if (!val.title) return bad('title', 'Add a title for this activity.');
    if (!val.event_date) return bad('event_date', 'Choose the event date.');
    if (!(val.duration_seconds >= 3 && val.duration_seconds <= 120)) return bad('duration_seconds', 'Seconds per item must be between 3 and 120.');
    if (val.starts_at && val.expires_at && new Date(val.expires_at) <= new Date(val.starts_at)) return bad('expires_at', '“Hide after” must be later than “Show from”.');
    return true;
  }

  async function save({ silent = false, forceDraft = false } = {}) {
    const val = values();
    if (forceDraft && !activity) val.state = 'draft';
    if (!validate(val)) return false;
    if (val.state === 'published' && !silent) {
      const list = entries();
      if (!list.length) { toast('Add at least one file before publishing.', { type: 'error' }); return false; }
      if (list.every((e) => stageOf(e) === 'failed')) { toast('None of the files are ready yet. Fix the failed uploads first.', { type: 'error' }); return false; }
    }
    const q = activity
      ? ctx.sb.from('activities').update(val).eq('id', activity.id).select('*').single()
      : ctx.sb.from('activities').insert(val).select('*').single();
    const { data, error } = await q;
    if (error) {
      toast(friendlyDbError(error), { type: 'error' });
      return false;
    }
    const wasNew = !activity;
    activity = data;
    dirty = false;
    if (wasNew) {
      try {
        history.replaceState(null, '', `#/activities/${activity.id}`);
      } catch {
        /* sandboxed preview frames disallow URL changes */
      }
      ctx.setCrumbs('Content', 'Activities', activity.title);
      if (silent) toast('Draft saved — uploading your files now.');
    }
    if (!silent) {
      toast(val.state === 'published' ? 'Saved and published.' : 'Activity saved.');
      ctx.go('#/activities');
    }
    return true;
  }

  view.querySelector('#save').addEventListener('click', (e) => withBusy(e.currentTarget, () => save()));
  view.querySelector('#delete')?.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: 'Delete this activity?', message: `“${activity.title}” and all its files will be permanently removed.`, confirmLabel: 'Delete permanently', danger: true });
    if (!ok) return;
    try {
      await api('/api/media-delete', { activity_id: activity.id });
      dirty = false;
      toast('Activity deleted.');
      ctx.go('#/activities');
    } catch (err) {
      toast(err.message, { type: 'error' });
    }
  });

  function drawPreview() {
    view.querySelector('#lp-title').textContent = form.title.value.trim() || 'Activity title';
    const parts = [formatEventDate(form.event_date.value), form.location.value.trim()].filter(Boolean);
    view.querySelector('#lp-meta').textContent = parts.join(' · ') || 'Date · Location';
    const firstImage = rows.find((r) => r.kind === 'image' && urls[r.id]?.display);
    const stage = view.querySelector('#lp-stage');
    const src = firstImage && urls[firstImage.id].display;
    if (src && stage.dataset.src !== src) {
      stage.dataset.src = src;
      stage.innerHTML = `<img src="${esc(src)}" alt="">`;
    }
  }

  const beforeUnload = (e) => {
    if (dirty || queue.busy) { e.preventDefault(); e.returnValue = ''; }
  };
  window.addEventListener('beforeunload', beforeUnload);

  // Resume polling for any Office files still converting.
  rows.filter((r) => r.processing_status === 'processing').forEach((r) => pollRow(r.id));
  drawFiles();

  return () => {
    window.removeEventListener('beforeunload', beforeUnload);
    sortable?.destroy();
  };
}
