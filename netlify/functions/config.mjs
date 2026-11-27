// GET /api/config — PUBLIC, non-secret runtime configuration for the browser.
// Only the project URL and the publishable (anon) key are returned. Never add secrets here.
import { handler, json } from './_lib/http.mjs';
import { publicEnv, limits, converterEnabled } from './_lib/env.mjs';

export default handler(['GET'], async () => {
  const { supabaseUrl, supabasePublishableKey } = publicEnv();
  const l = limits();
  return json(
    200,
    {
      configured: Boolean(supabaseUrl && supabasePublishableKey),
      supabaseUrl,
      supabasePublishableKey,
      timezone: 'Africa/Lagos',
      uploadMb: l.uploadMb,
      maxVideoSeconds: l.maxVideoSeconds,
      maxFilesPerBatch: l.maxFilesPerBatch,
      converterEnabled: converterEnabled(),
    },
    { 'cache-control': 'public, max-age=60' },
  );
});

export const config = { path: '/api/config' };
