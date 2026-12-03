import { icon } from '../lib/icons.js';
import { esc, html, raw, relativeTime } from '../lib/ui.js';
import { friendlyDbError } from '../lib/api.js';
import { scheduleStatus, formatEventDate, PENDING_FILE_STATES } from '../../../shared/schedule.js';
import { ROLE_LABELS, can } from '../../../shared/roles.js';
import { statusBadge, ACTIVITY_COLUMNS, emptyState, skeletonRows, coverFile, previewUrls, kindIcon } from './shared.js';

export async function renderDashboard(ctx, _m, view) {
  ctx.setCrumbs('Dashboard');
  const words = (ctx.profile.full_name || '').trim().split(/\s+/).filter(Boolean);
  // Short names are shown in full (e.g. "Demo Administrator"); longer names use the first name.
  const first = words.length === 0 ? 'there' : words.length <= 2 ? words.join(' ') : words[0];
  const hour = Number(new Intl.DateTimeFormat('en', { timeZone: 'Africa/Lagos', hour: 'numeric', hour12: false }).format(new Date()));
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  view.innerHTML = html`
    <div class="page-head">
      <div><h1>${greet}, ${first}</h1><p>Here is what is on the NBTE screens right now · ${ROLE_LABELS[ctx.profile.role]}</p></div>
      <div class="page-actions">
        <a class="btn" href="/screen" target="_blank" rel="noopener">${raw(icon('monitor'))} Preview screen</a>
        <a class="btn btn-primary" href="#/activities/new">${raw(icon('plus'))} Add activity</a>
      </div>
    </div>
    <div class="stats" id="stats">${raw(Array.from({ length: 4 }, () => '<div class="stat"><div class="skeleton" style="height:84px"></div></div>').join(''))}</div>
    <div class="grid-2">
      <section class="panel"><div class="panel-head"><div><h2>Playing now</h2><p>In screen order, after the two permanent slides</p></div><a class="btn btn-sm" href="#/activities">Manage</a></div><div id="playing">${raw(skeletonRows(3))}</div></section>
      <section class="panel"><div class="panel-head"><div><h2>Recently updated</h2><p>Latest changes by the team</p></div></div><div id="recent">${raw(skeletonRows(3))}</div></section>
    </div>`;

  const { data: activities, error } = await ctx.sb.from('activities').select(ACTIVITY_COLUMNS).order('position');
  if (error) {
    view.querySelector('#stats').innerHTML = `<div class="panel" style="grid-column:1/-1"><div class="empty"><h3>Could not load activities</h3><p>${esc(friendlyDbError(error))}</p></div></div>`;
    return;
  }
  const by = (s) => activities.filter((a) => scheduleStatus(a) === s);
  const processing = activities.filter((a) => a.activity_files.some((f) => PENDING_FILE_STATES.includes(f.processing_status) || f.processing_status === 'failed'));
  const live = by('live');

  const stat = (cls, label, value, sub, ico, href) =>
    `<a class="stat ${cls}" href="${href}"><div class="stat-label">${label}</div><div class="stat-value">${value}</div><div class="stat-sub">${sub}</div><div class="stat-ico">${icon(ico)}</div></a>`;
  view.querySelector('#stats').innerHTML = [
    stat('feature live', 'Live on screen', live.length, `${live.reduce((n, a) => n + a.activity_files.length, 0)} media items`, 'monitor', '#/activities'),
    stat('scheduled', 'Scheduled', by('scheduled').length, 'Will go live automatically', 'calendar', '#/activities'),
    stat('draft', 'Drafts', by('draft').length, 'Not visible to the public', 'edit', '#/activities'),
    stat('processing', 'Processing / attention', processing.length, 'Uploads still preparing or failed', 'clock', '#/activities'),
  ].join('');

  const covers = await previewUrls(live.map((a) => coverFile(a.activity_files)?.id).filter(Boolean));
  view.querySelector('#playing').innerHTML = live.length
    ? `<ul class="list">${live
        .map((a) => {
          const cover = coverFile(a.activity_files);
          const url = cover && covers[cover.id]?.display;
          return `<li class="list-row"><div class="thumb">${url ? `<img src="${esc(url)}" alt="">` : kindIcon(a.activity_files[0]?.kind)}</div>
            <div><a class="t act-title" href="#/activities/${a.id}">${esc(a.title)}</a><div class="s">${esc(formatEventDate(a.event_date) || 'No date')} · ${a.activity_files.length} item${a.activity_files.length === 1 ? '' : 's'} · ${a.duration_seconds}s each</div></div>
            ${statusBadge(a)}</li>`;
        })
        .join('')}</ul>`
    : emptyState({ ico: 'monitor', title: 'Only the permanent slides are playing', text: 'Publish an activity to show it on the smart screens after the two welcome slides.', action: '<a class="btn btn-primary" href="#/activities/new">Add activity</a>' });

  const recent = [...activities].sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at)).slice(0, 6);
  view.querySelector('#recent').innerHTML = recent.length
    ? `<ul class="list">${recent
        .map((a) => `<li class="list-row" style="grid-template-columns:1fr auto"><div><a class="t act-title" href="#/activities/${a.id}">${esc(a.title)}</a><div class="s">Updated ${esc(relativeTime(a.updated_at))}</div></div>${statusBadge(a)}</li>`)
        .join('')}</ul>`
    : emptyState({ ico: 'sparkle', title: 'No activities yet', text: 'Your team’s work will appear here.' });

  if (can.manageUsers(ctx.profile.role)) {
    view.insertAdjacentHTML('beforeend', `<div class="hint-box" style="margin-top:20px">Tip: replace the photographs on the two permanent opening slides from <a href="#/slides">Permanent slides</a>. Their order can never change.</div>`);
  }
}
