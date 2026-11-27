// Caller verification. The browser's claimed role/user id is NEVER trusted: the access token is
// verified with Supabase Auth and the role/status is read from public.profiles server-side.
import { HttpError } from './http.mjs';
import { adminClient } from './supabase-admin.mjs';
import { STAFF_ROLES } from '../../../shared/roles.js';

export function bearerToken(req) {
  const header = req.headers.get('authorization') || '';
  const match = /^Bearer\s+([A-Za-z0-9\-_.]+)$/.exec(header.trim());
  return match ? match[1] : null;
}

/**
 * @param {Request} req
 * @param {{ roles?: string[] }} options  allow-list of roles; defaults to any staff role
 * @returns {Promise<{ user: object, profile: object, db: object }>}
 */
export async function requireStaff(req, { roles = STAFF_ROLES } = {}) {
  const token = bearerToken(req);
  if (!token) throw new HttpError(401, 'Please sign in again.', 'unauthenticated');

  const db = adminClient();
  const { data, error } = await db.auth.getUser(token);
  if (error || !data?.user) throw new HttpError(401, 'Your session has expired. Please sign in again.', 'unauthenticated');

  const { data: profile, error: profileError } = await db
    .from('profiles')
    .select('id, full_name, email, role, status')
    .eq('id', data.user.id)
    .maybeSingle();
  if (profileError) throw profileError;
  if (!profile) throw new HttpError(403, 'Your account has not been set up for this portal.', 'no_profile');
  if (profile.status !== 'active') throw new HttpError(403, 'Your account has been deactivated.', 'disabled');
  if (!roles.includes(profile.role)) throw new HttpError(403, 'You do not have permission to do that.', 'forbidden');

  return { user: data.user, profile, db };
}
