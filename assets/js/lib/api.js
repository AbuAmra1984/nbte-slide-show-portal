// Calls to Netlify Functions with the signed-in user's access token.
import { getSupabase } from './supabase.js';

export class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function api(path, body, { method = 'POST' } = {}) {
  const sb = await getSupabase();
  const { data } = await sb.auth.getSession();
  const token = data?.session?.access_token;
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: method === 'GET' ? undefined : JSON.stringify(body || {}),
    });
  } catch {
    throw new ApiError('You appear to be offline. Check the connection and try again.', 0, 'network');
  }
  let payload = {};
  try {
    payload = await res.json();
  } catch {
    /* non-JSON (e.g. gateway timeout) */
  }
  if (!res.ok) {
    throw new ApiError(payload.error || friendlyStatus(res.status), res.status, payload.code);
  }
  return payload;
}

function friendlyStatus(status) {
  if (status === 401) return 'Your session has expired. Please sign in again.';
  if (status === 403) return 'You do not have permission to do that.';
  if (status === 404) return 'The service could not be found. Please contact ICT.';
  if (status >= 500) return 'The server is having trouble. Please try again shortly.';
  return 'Something went wrong. Please try again.';
}

/** Map Supabase/PostgREST errors to calm, staff-friendly text (never raw provider messages). */
export function friendlyDbError(error) {
  if (!error) return '';
  const code = error.code || '';
  if (code === '42501' || /permission|row-level/i.test(error.message || '')) return 'You do not have permission to make that change.';
  if (code === '23514') return 'Some values are not valid. Check the dates and duration.';
  if (code === 'PGRST116') return 'That item no longer exists.';
  if (/fetch|network/i.test(error.message || '')) return 'You appear to be offline. Check the connection and try again.';
  return 'The change could not be saved. Please try again.';
}
