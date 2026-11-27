import { createClient } from '@supabase/supabase-js';
import { serverEnv } from './env.mjs';

let override = null;
let cached = null;

/** Service-role client. Bypasses RLS — only use AFTER the caller has been authorised. */
export function adminClient() {
  if (override) return override;
  if (!cached) {
    const { url, serviceKey } = serverEnv();
    cached = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { 'x-client-info': 'nbte-portal-functions' } },
    });
  }
  return cached;
}

/** Test hook: inject a fake client. */
export function __setAdminClientForTests(client) {
  override = client;
}
