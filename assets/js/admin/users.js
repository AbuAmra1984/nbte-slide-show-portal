// Staff management — Super Administrator only. All actions go through /api/admin-users, which
// re-verifies the caller's role server-side (a Media Team user calling it directly gets 403).
import { icon } from '../lib/icons.js';
import { esc, toast, confirmDialog, withBusy, relativeTime } from '../lib/ui.js';
import { api } from '../lib/api.js';
import { ROLE_LABELS, ASSIGNABLE_ROLES } from '../../../shared/roles.js';
import { emptyState, skeletonRows } from './shared.js';

export async function renderUsers(ctx, _m, view) {
  ctx.setCrumbs('Administration', 'Users');
  let users = [];
  view.innerHTML = `
    <div class="page-head">
      <div><h1>Users</h1><p>Invite staff by email. They choose their own password through a secure link.</p></div>
      <div class="page-actions"><button class="btn btn-primary" id="invite">${icon('plus')} Invite staff member</button></div>
    </div>
    <section class="panel"><div id="table">${skeletonRows(4)}</div></section>
    <dialog class="dialog" id="invite-dialog">
      <form method="dialog" id="invite-form" novalidate>
        <div class="dialog-body">
          <h2>Invite a staff member</h2>
          <p>They will receive an email from the portal with a link to set their password.</p>
          <div style="display:grid;gap:14px;margin-top:18px">
            <label class="field"><span>Full name</span><input class="input" name="full_name" maxlength="120" required autocomplete="off"></label>
            <label class="field"><span>Email address</span><input class="input" type="email" name="email" required autocomplete="off"></label>
            <label class="field"><span>Role</span>
              <select class="select" name="role" required>
                <option value="">Choose a role…</option>
                ${ASSIGNABLE_ROLES.map((r) => `<option value="${r}">${ROLE_LABELS[r]}</option>`).join('')}
              </select>
              <small>Media Team and ICT Staff can manage activity content. Neither can manage users or permanent slides.</small>
            </label>
          </div>
        </div>
        <div class="dialog-actions">
          <button class="btn btn-ghost" value="cancel" formnovalidate>Cancel</button>
          <button class="btn btn-primary" id="send-invite" value="send" data-busy="Sending invitation…">${icon('mail')} Send invitation</button>
        </div>
      </form>
    </dialog>`;

  const table = view.querySelector('#table');
  const dlg = view.querySelector('#invite-dialog');
  const form = view.querySelector('#invite-form');

  async function load() {
    try {
      ({ users } = await api('/api/admin-users', { action: 'list' }));
      draw();
    } catch (err) {
      table.innerHTML = emptyState({ ico: 'x', title: 'Could not load users', text: esc(err.message) });
    }
  }

  function initials(n = '') {
    return n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '•';
  }

  function statusCell(u) {
    if (u.status === 'disabled') return '<span class="badge badge-failed">Deactivated</span>';
    if (u.invitation_pending) return '<span class="badge badge-processing">Invitation pending</span>';
    return '<span class="badge badge-live">Active</span>';
  }

  function draw() {
    if (!users.length) {
      table.innerHTML = emptyState({ ico: 'users', title: 'No staff yet', text: 'Invite your Media Team and ICT colleagues.' });
      return;
    }
    table.innerHTML = `<div class="table-wrap"><table class="table">
      <thead><tr><th>Staff member</th><th>Role</th><th>Last sign-in</th><th>Status</th><th><span class="sr-only">Actions</span></th></tr></thead>
      <tbody>${users.map(rowHtml).join('')}</tbody></table></div>`;
    table.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', () => act(b)));
    table.querySelectorAll('[data-role]').forEach((s) => s.addEventListener('change', () => changeRole(s)));
  }

  function rowHtml(u) {
    const self = u.id === ctx.profile.id;
    const isSuper = u.role === 'super_admin';
    const roleCell = isSuper || self
      ? `<span class="role-tag ${isSuper ? 'super' : ''}">${ROLE_LABELS[u.role]}</span>`
      : `<select class="select" style="min-height:36px;width:auto" data-role="${u.id}" aria-label="Role for ${esc(u.full_name)}">${ASSIGNABLE_ROLES.map((r) => `<option value="${r}" ${u.role === r ? 'selected' : ''}>${ROLE_LABELS[r]}</option>`).join('')}</select>`;
    let actions = '';
    if (!self && !isSuper) {
      if (u.status === 'active') {
        actions += `<button class="btn btn-sm" data-a="resend" data-id="${u.id}" data-busy="Sending…">${icon('mail')} ${u.invitation_pending ? 'Resend invite' : 'Send reset link'}</button>`;
        actions += `<button class="btn btn-sm btn-danger" data-a="deactivate" data-id="${u.id}">${icon('ban')} Deactivate</button>`;
      } else {
        actions += `<button class="btn btn-sm" data-a="reactivate" data-id="${u.id}" data-busy="Reactivating…">${icon('check')} Reactivate</button>`;
        actions += `<button class="btn btn-sm btn-danger" data-a="delete" data-id="${u.id}">${icon('trash')} Delete</button>`;
      }
    } else if (self) {
      actions = '<span class="hint">This is you</span>';
    }
    return `<tr>
      <td><div class="person"><div class="avatar">${esc(initials(u.full_name || u.email))}</div><div><b>${esc(u.full_name || '—')}</b><small>${esc(u.email)}</small></div></div></td>
      <td>${roleCell}</td>
      <td>${u.last_sign_in_at ? esc(relativeTime(u.last_sign_in_at)) : '<span class="hint">Never</span>'}</td>
      <td>${statusCell(u)}</td>
      <td><div class="row-actions">${actions}</div></td></tr>`;
  }

  async function changeRole(select) {
    const u = users.find((x) => x.id === select.dataset.role);
    try {
      await api('/api/admin-users', { action: 'update_role', user_id: u.id, role: select.value });
      u.role = select.value;
      toast(`${u.full_name} is now ${ROLE_LABELS[u.role]}.`);
    } catch (err) {
      select.value = u.role;
      toast(err.message, { type: 'error' });
    }
  }

  async function act(btn) {
    const u = users.find((x) => x.id === btn.dataset.id);
    const a = btn.dataset.a;
    let body = { action: a, user_id: u.id };
    if (a === 'deactivate') {
      const ok = await confirmDialog({ title: `Deactivate ${u.full_name}?`, message: 'They will be signed out of the portal and cannot sign in again until reactivated. Their content stays.', confirmLabel: 'Deactivate', danger: true });
      if (!ok) return;
    }
    if (a === 'delete') {
      const typed = await confirmDialog({
        title: `Delete ${u.full_name}'s account?`,
        message: 'This permanently removes their login. Activities they created are kept. Type their email address to confirm.',
        confirmLabel: 'Delete account', danger: true, requireText: true, inputLabel: u.email,
      });
      if (!typed) return;
      body.confirm_email = typed;
    }
    await withBusy(btn, async () => {
      try {
        const res = await api('/api/admin-users', body);
        toast(res.message || { deactivate: 'Account deactivated.', reactivate: 'Account reactivated.', delete: 'Account deleted.' }[a] || 'Done.');
        await load();
      } catch (err) {
        toast(err.message, { type: 'error' });
      }
    });
  }

  view.querySelector('#invite').addEventListener('click', () => { form.reset(); dlg.showModal(); form.full_name.focus(); });
  form.addEventListener('submit', async (e) => {
    if (e.submitter?.value !== 'send') return;
    e.preventDefault();
    const body = { action: 'invite', full_name: form.full_name.value.trim(), email: form.email.value.trim(), role: form.role.value };
    if (body.full_name.length < 2) return toast('Enter the staff member’s full name.', { type: 'error' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) return toast('Enter a valid email address.', { type: 'error' });
    if (!ASSIGNABLE_ROLES.includes(body.role)) return toast('Choose Media Team or ICT Staff.', { type: 'error' });
    await withBusy(view.querySelector('#send-invite'), async () => {
      try {
        await api('/api/admin-users', body);
        dlg.close();
        toast(`Invitation sent to ${body.email}.`);
        await load();
      } catch (err) {
        toast(err.message, { type: 'error' });
      }
    });
  });

  await load();
}
