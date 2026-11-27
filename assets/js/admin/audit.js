import { esc, formatLagos } from '../lib/ui.js';
import { friendlyDbError } from '../lib/api.js';
import { emptyState, skeletonRows } from './shared.js';

const LABELS = {
  'user.invited': 'invited a staff member', 'user.invitation_resent': 'resent an invitation', 'user.role_changed': 'changed a role',
  'user.deactivated': 'deactivated an account', 'user.reactivated': 'reactivated an account', 'user.deleted': 'deleted an account',
  'activity.created': 'created an activity', 'activity.published': 'published an activity', 'activity.unpublished': 'unpublished an activity',
  'activity.set_draft': 'moved an activity to draft', 'activity.rescheduled': 'rescheduled an activity', 'activity.deleted': 'deleted an activity',
  'file.deleted': 'removed a file', 'permanent_slide.image_replaced': 'replaced a permanent slide image', 'permanent_slide.alt_updated': 'updated a slide description',
  'permanent_slide.reset_to_design': 'reset a permanent slide', 'permanent_slide.image_restored': 'restored a permanent slide image',
};

export async function renderAudit(ctx, _m, view) {
  ctx.setCrumbs('Administration', 'Audit log');
  view.innerHTML = `<div class="page-head"><div><h1>Audit log</h1><p>Who changed users, publication, permanent slides and deletions — most recent first.</p></div></div>
    <section class="panel"><div id="log">${skeletonRows(5)}</div></section>`;
  const { data, error } = await ctx.sb.from('audit_log').select('*').order('created_at', { ascending: false }).limit(200);
  const log = view.querySelector('#log');
  if (error) return (log.innerHTML = emptyState({ ico: 'x', title: 'Could not load the audit log', text: friendlyDbError(error) }));
  if (!data.length) return (log.innerHTML = emptyState({ ico: 'history', title: 'No activity recorded yet', text: 'Changes will be listed here.' }));
  log.innerHTML = data
    .map((r) => {
      const d = r.details || {};
      const subject = d.title || d.email || d.name || (r.entity_type === 'permanent_slide' ? `Slide ${r.entity_id}` : '');
      return `<div class="audit-row"><time datetime="${esc(r.created_at)}">${esc(formatLagos(r.created_at))}</time>
        <div><b>${esc(r.actor_email || 'System')}</b> ${esc(LABELS[r.action] || r.action)} ${subject ? `· <span>${esc(subject)}</span>` : ''} <code>${esc(r.action)}</code></div></div>`;
    })
    .join('');
}
