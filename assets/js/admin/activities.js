import Sortable from 'sortablejs';
import { icon } from '../lib/icons.js';
import { esc, toast, confirmDialog, withBusy } from '../lib/ui.js';
import { api, friendlyDbError } from '../lib/api.js';
import { scheduleStatus, formatEventDate } from '../../../shared/schedule.js';
import { formatLagos } from '../lib/ui.js';
import { statusBadge, processingBadge, ACTIVITY_COLUMNS, emptyState, skeletonRows, coverFile, previewUrls, kindIcon } from './shared.js';

const FILTERS = [
  ['all', 'All'],
  ['live', 'Live'],
  ['scheduled', 'Scheduled'],
  ['draft', 'Drafts'],
  ['off', 'Unpublished & expired'],
];

export async function renderActivities(ctx, _m, view) {
  ctx.setCrumbs('Content', 'Activities');
  let all = [];
  let filter = sessionStorage.getItem('nbte.filter') || 'all';
  let query = '';
  let sortable = null;
  let covers = {};

  view.innerHTML = `
    <div class="page-head">
      <div><h1>Activities</h1><p>Batches play in this order after the two permanent slides. Drag to reorder.</p></div>
      <div class="page-actions"><a class="btn btn-primary" href="#/activities/new">${icon('plus')} Add activity</a></div>
    </div>
    <section class="panel">
      <div class="toolbar">
        <label class="search">${icon('search')}<span class="sr-only">Search activities</span><input class="input" type="search" placeholder="Search title, description or location" id="q"></label>
        <div class="segmented" role="tablist" id="filters"></div>
      </div>
      <div id="list">${skeletonRows(4)}</div>
    </section>`;

  const listEl = view.querySelector('#list');
  view.querySelector('#q').addEventListener('input', (e) => {
    query = e.target.value.trim().toLowerCase();
    draw();
  });

  async function load() {
    const { data, error } = await ctx.sb.from('activities').select(ACTIVITY_COLUMNS).order('position');
    if (error) {
      listEl.innerHTML = emptyState({ ico: 'x', title: 'Could not load activities', text: friendlyDbError(error) });
      return;
    }
    all = data;
    covers = await previewUrls(all.map((a) => coverFile(a.activity_files)?.id).filter(Boolean));
    draw();
  }

  function matches(a) {
    const s = scheduleStatus(a);
    if (filter === 'off' && !(s === 'unpublished' || s === 'expired')) return false;
    if (!['all', 'off'].includes(filter) && s !== filter) return false;
    if (query && ![a.title, a.description, a.location].some((v) => (v || '').toLowerCase().includes(query))) return false;
    return true;
  }

  function counts() {
    const c = { all: all.length, live: 0, scheduled: 0, draft: 0, off: 0 };
    for (const a of all) {
      const s = scheduleStatus(a);
      if (s === 'unpublished' || s === 'expired') c.off++;
      else c[s]++;
    }
    return c;
  }

  function draw() {
    const c = counts();
    view.querySelector('#filters').innerHTML = FILTERS.map(
      ([k, label]) => `<button role="tab" aria-selected="${k === filter}" class="${k === filter ? 'is-on' : ''}" data-f="${k}">${label}<span class="n">${c[k]}</span></button>`,
    ).join('');
    view.querySelectorAll('[data-f]').forEach((b) =>
      b.addEventListener('click', () => {
        filter = b.dataset.f;
        sessionStorage.setItem('nbte.filter', filter);
        draw();
      }),
    );

    const rows = all.filter(matches);
    if (!all.length) {
      listEl.innerHTML = emptyState({ title: 'No activities yet', text: 'Create your first activity batch — add photos, videos, PDFs or presentations and publish them to the smart screens.', action: '<a class="btn btn-primary" href="#/activities/new">Add activity</a>' });
      return;
    }
    if (!rows.length) {
      listEl.innerHTML = emptyState({ ico: 'search', title: 'Nothing matches', text: 'Try a different search or filter.' });
      return;
    }
    const canDrag = filter === 'all' && !query;
    listEl.innerHTML = `<ul class="act-list" id="sortable">${rows.map((a) => row(a, canDrag)).join('')}</ul>`;
    bindRows();
    sortable?.destroy();
    sortable = canDrag
      ? Sortable.create(listEl.querySelector('#sortable'), { handle: '.drag', animation: 180, onEnd: () => saveOrder([...listEl.querySelectorAll('.act')].map((li) => li.dataset.id)) })
      : null;
  }

  function row(a, canDrag) {
    const cover = coverFile(a.activity_files);
    const url = cover && covers[cover.id]?.display;
    const s = scheduleStatus(a);
    const window = a.starts_at || a.expires_at
      ? `<span>${icon('clock')} ${a.starts_at ? esc(formatLagos(a.starts_at)) : 'Now'} → ${a.expires_at ? esc(formatLagos(a.expires_at)) : 'No end'}</span>`
      : '';
    return `
      <li class="act" data-id="${a.id}">
        <button class="drag" aria-label="Drag to reorder" ${canDrag ? '' : 'hidden'}>${icon('drag')}</button>
        <div class="act-cover">${url ? `<img src="${esc(url)}" alt="" loading="lazy">` : kindIcon(a.activity_files[0]?.kind)}</div>
        <div class="act-main">
          <a class="act-title" href="#/activities/${a.id}">${esc(a.title)}</a>
          <div class="act-meta">
            ${statusBadge(a)} ${processingBadge(a.activity_files)}
            ${a.event_date ? `<span>${icon('calendar')} ${esc(formatEventDate(a.event_date))}</span>` : ''}
            ${a.location ? `<span>${icon('pin')} ${esc(a.location)}</span>` : ''}
            <span>${icon('layers')} ${a.activity_files.length} item${a.activity_files.length === 1 ? '' : 's'}</span>
            ${window}
          </div>
        </div>
        <div class="act-actions">
          ${canDrag ? `<div class="order-btns"><button class="btn btn-ghost btn-icon btn-sm" data-move="-1" aria-label="Move up">${icon('arrowUp')}</button><button class="btn btn-ghost btn-icon btn-sm" data-move="1" aria-label="Move down">${icon('arrowDown')}</button></div>` : ''}
          ${s === 'draft' || s === 'unpublished'
            ? `<button class="btn btn-sm" data-act="publish" data-busy="Publishing…">${icon('eye')}<span class="btn-label">Publish</span></button>`
            : `<button class="btn btn-sm" data-act="unpublish" data-busy="Updating…">${icon('ban')}<span class="btn-label">Unpublish</span></button>`}
          <a class="btn btn-ghost btn-icon btn-sm" href="#/activities/${a.id}" aria-label="Edit">${icon('edit')}</a>
          <button class="btn btn-ghost btn-icon btn-sm" data-act="delete" aria-label="Delete">${icon('trash')}</button>
        </div>
      </li>`;
  }

  function bindRows() {
    listEl.querySelectorAll('.act').forEach((li) => {
      const a = all.find((x) => x.id === li.dataset.id);
      li.querySelectorAll('[data-act]').forEach((btn) =>
        btn.addEventListener('click', () => {
          if (btn.dataset.act === 'delete') return remove(a);
          withBusy(btn, () => setState(a, btn.dataset.act === 'publish' ? 'published' : 'unpublished'));
        }),
      );
      li.querySelectorAll('[data-move]').forEach((btn) =>
        btn.addEventListener('click', () => {
          const ids = all.map((x) => x.id);
          const i = ids.indexOf(a.id);
          const j = i + Number(btn.dataset.move);
          if (j < 0 || j >= ids.length) return;
          [ids[i], ids[j]] = [ids[j], ids[i]];
          saveOrder(ids);
        }),
      );
    });
  }

  async function setState(a, state) {
    if (state === 'published' && !a.activity_files.length) {
      toast('Add at least one file before publishing.', { type: 'error' });
      return;
    }
    const { error } = await ctx.sb.from('activities').update({ state }).eq('id', a.id);
    if (error) return toast(friendlyDbError(error), { type: 'error' });
    a.state = state;
    toast(state === 'published' ? `“${a.title}” is published.` : `“${a.title}” was taken off the screen.`);
    draw();
  }

  async function saveOrder(ids) {
    const { error } = await ctx.sb.rpc('reorder_activities', { ordered_ids: ids });
    if (error) {
      toast(friendlyDbError(error), { type: 'error' });
      return load();
    }
    all.sort((x, y) => ids.indexOf(x.id) - ids.indexOf(y.id));
    toast('Screen order saved.');
    draw();
  }

  async function remove(a) {
    const ok = await confirmDialog({
      title: 'Delete this activity?',
      message: `“${a.title}” and its ${a.activity_files.length} file(s) will be permanently removed from the portal and the screens. This cannot be undone.`,
      confirmLabel: 'Delete permanently',
      danger: true,
    });
    if (!ok) return;
    try {
      await api('/api/media-delete', { activity_id: a.id });
      all = all.filter((x) => x.id !== a.id);
      toast('Activity deleted.');
      draw();
    } catch (err) {
      toast(err.message, { type: 'error' });
    }
  }

  await load();
  return () => sortable?.destroy();
}
