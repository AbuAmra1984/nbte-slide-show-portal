import { createClient } from '@supabase/supabase-js';
import { loadConfig } from './config.js';

let client = null;

/** Browser client using the PUBLISHABLE key only. Everything it can do is limited by RLS. */
export async function getSupabase() {
  if (client) return client;
  const cfg = await loadConfig();
  if (!cfg.configured) {
    const err = new Error('The portal has not been connected to Supabase yet.');
    err.code = 'not_configured';
    throw err;
  }
  client = createClient(cfg.supabaseUrl, cfg.supabasePublishableKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'implicit',
      // Only set by the offline demo preview; production uses the default (localStorage).
      ...(globalThis.__nbteAuthStorage ? { storage: globalThis.__nbteAuthStorage } : {}),
    },
  });
  return client;
}
