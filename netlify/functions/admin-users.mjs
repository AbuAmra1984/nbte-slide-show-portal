// POST /api/admin-users — staff account management. SUPER ADMINISTRATOR ONLY (verified server-side).
// Actions: list | invite | resend | update_role | deactivate | reactivate | delete
import { handler, json, readJson, HttpError, requireUuid, requireString, requireEmail } from './_lib/http.mjs';
import { requireStaff } from './_lib/auth.mjs';
import { audit } from './_lib/audit.mjs';
import { siteUrl } from './_lib/env.mjs';
import { ROLES, ASSIGNABLE_ROLES } from '../../shared/roles.js';

const BAN_FOREVER = '876000h'; // ~100 years

function requireAssignableRole(role) {
  if (!ASSIGNABLE_ROLES.includes(role)) throw new HttpError(400, 'Choose either Media Team or ICT Staff.');
  return role;
}

async function loadTarget(db, userId) {
  const { data, error } = await db.from('profiles').select('id, full_name, email, role, status').eq('id', userId).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, 'That staff member could not be found.');
  return data;
}

function guardTarget(actor, target, verb) {
  if (target.id === actor.id) throw new HttpError(400, `You cannot ${verb} your own account.`);
  if (target.role === ROLES.SUPER_ADMIN) {
    throw new HttpError(400, `Super Administrator accounts cannot be ${verb}d here. Change them in the Supabase dashboard.`);
  }
}

async function listAuthUsers(db) {
  const map = new Map();
  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    for (const u of data.users) map.set(u.id, u);
    if (data.users.length < 200) break;
  }
  return map;
}

export async function invite(db, actor, body, req) {
  const fullName = requireString(body.full_name, 'Full name', { min: 2, max: 120 });
  const email = requireEmail(body.email);
  const role = requireAssignableRole(body.role);

  const { data: existing, error: existingError } = await db.from('profiles').select('id').ilike('email', email).maybeSingle();
  if (existingError) throw existingError;
  if (existing) throw new HttpError(409, 'A staff member with this email already exists. Use “Resend invitation” instead.');

  const { data, error } = await db.auth.admin.inviteUserByEmail(email, {
    redirectTo: `${siteUrl(req)}/login?mode=setup`,
    data: { full_name: fullName },
  });
  if (error || !data?.user) {
    console.error('[admin-users] invite failed', error?.message);
    if (/already|registered|exists/i.test(error?.message || '')) {
      throw new HttpError(409, 'This email already has a Supabase account. Ask ICT to link it, or use a different email.');
    }
    if (/rate|limit/i.test(error?.message || '')) {
      throw new HttpError(429, 'Too many emails have been sent recently. Please wait a few minutes and try again.');
    }
    throw new HttpError(502, 'The invitation email could not be sent. Check the email settings and try again.');
  }

  const { error: profileError } = await db
    .from('profiles')
    .upsert({ id: data.user.id, full_name: fullName, email, role, status: 'active' }, { onConflict: 'id' });
  if (profileError) throw profileError;

  await audit(db, actor, 'user.invited', 'profile', data.user.id, { email, role, full_name: fullName });
  return { user: { id: data.user.id, full_name: fullName, email, role, status: 'active', invitation_pending: true } };
}

const actions = {
  async list(db) {
    const [{ data: profiles, error }, authUsers] = await Promise.all([
      db.from('profiles').select('id, full_name, email, role, status, created_at, updated_at').order('created_at', { ascending: true }),
      listAuthUsers(db),
    ]);
    if (error) throw error;
    return {
      users: profiles.map((p) => {
        const u = authUsers.get(p.id);
        return {
          ...p,
          last_sign_in_at: u?.last_sign_in_at ?? null,
          invited_at: u?.invited_at ?? null,
          invitation_pending: Boolean(u && !u.last_sign_in_at),
        };
      }),
    };
  },

  invite: (db, actor, body, req) => invite(db, actor, body, req),

  async resend(db, actor, body, req) {
    const target = await loadTarget(db, requireUuid(body.user_id, 'user'));
    if (target.status !== 'active') throw new HttpError(400, 'Reactivate this account before sending a new link.');
    const { data: authUser } = await db.auth.admin.getUserById(target.id);
    const neverSignedIn = !authUser?.user?.last_sign_in_at;
    let error;
    if (neverSignedIn) {
      ({ error } = await db.auth.admin.inviteUserByEmail(target.email, { redirectTo: `${siteUrl(req)}/login?mode=setup` }));
    }
    if (!neverSignedIn || error) {
      // Already-confirmed users (or Supabase refusing a re-invite) get a password-setup link instead.
      ({ error } = await db.auth.resetPasswordForEmail(target.email, { redirectTo: `${siteUrl(req)}/login?mode=reset` }));
    }
    if (error) {
      console.error('[admin-users] resend failed', error.message);
      throw new HttpError(502, 'The email could not be sent. Please wait a minute and try again.');
    }
    await audit(db, actor, 'user.invitation_resent', 'profile', target.id, { email: target.email });
    return { ok: true, message: `A new secure link was emailed to ${target.email}.` };
  },

  async update_role(db, actor, body) {
    const target = await loadTarget(db, requireUuid(body.user_id, 'user'));
    guardTarget(actor, target, 'change');
    const role = requireAssignableRole(body.role);
    const { error } = await db.from('profiles').update({ role }).eq('id', target.id);
    if (error) throw error;
    await audit(db, actor, 'user.role_changed', 'profile', target.id, { from: target.role, to: role });
    return { ok: true };
  },

  async deactivate(db, actor, body) {
    const target = await loadTarget(db, requireUuid(body.user_id, 'user'));
    guardTarget(actor, target, 'deactivate');
    const { error } = await db.from('profiles').update({ status: 'disabled' }).eq('id', target.id);
    if (error) throw error;
    // Ban in Auth too, so the person cannot obtain new sessions. RLS already blocks them immediately.
    const { error: banError } = await db.auth.admin.updateUserById(target.id, { ban_duration: BAN_FOREVER });
    if (banError) console.error('[admin-users] ban failed', banError.message);
    await audit(db, actor, 'user.deactivated', 'profile', target.id, { email: target.email });
    return { ok: true };
  },

  async reactivate(db, actor, body) {
    const target = await loadTarget(db, requireUuid(body.user_id, 'user'));
    guardTarget(actor, target, 'reactivate');
    const { error } = await db.from('profiles').update({ status: 'active' }).eq('id', target.id);
    if (error) throw error;
    const { error: banError } = await db.auth.admin.updateUserById(target.id, { ban_duration: 'none' });
    if (banError) console.error('[admin-users] unban failed', banError.message);
    await audit(db, actor, 'user.reactivated', 'profile', target.id, { email: target.email });
    return { ok: true };
  },

  async delete(db, actor, body) {
    const target = await loadTarget(db, requireUuid(body.user_id, 'user'));
    guardTarget(actor, target, 'delete');
    if (target.status !== 'disabled') throw new HttpError(400, 'Deactivate the account first, then delete it.');
    if (String(body.confirm_email || '').trim().toLowerCase() !== String(target.email).toLowerCase()) {
      throw new HttpError(400, 'Type the staff member’s email address exactly to confirm deletion.');
    }
    // Content they created is kept (created_by is set to null by the foreign key).
    const { error } = await db.auth.admin.deleteUser(target.id);
    if (error) throw error;
    await audit(db, actor, 'user.deleted', 'profile', target.id, { email: target.email, full_name: target.full_name, role: target.role });
    return { ok: true };
  },
};

export default handler(['POST'], async (req) => {
  const { profile, db } = await requireStaff(req, { roles: [ROLES.SUPER_ADMIN] });
  const body = await readJson(req);
  const action = actions[body.action];
  if (!action) throw new HttpError(400, 'Unknown action.');
  return json(200, await action(db, profile, body, req));
});

export const config = { path: '/api/admin-users' };
