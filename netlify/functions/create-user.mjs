// Backwards-compatible route from the starter (/.netlify/functions/create-user).
// Same rules as /api/admin-users { action: "invite" }: active Super Administrators only.
import { handler, json, readJson } from './_lib/http.mjs';
import { requireStaff } from './_lib/auth.mjs';
import { invite } from './admin-users.mjs';
import { ROLES } from '../../shared/roles.js';

export default handler(['POST'], async (req) => {
  const { profile, db } = await requireStaff(req, { roles: [ROLES.SUPER_ADMIN] });
  const body = await readJson(req);
  return json(201, await invite(db, profile, body, req));
});
