// Server-side configuration. SUPABASE_SERVICE_ROLE_KEY and converter secrets are read ONLY here.
import { DEFAULT_LIMITS } from '../../../shared/media-policy.js';
import { HttpError } from './http.mjs';

const read = (name) => (globalThis.Netlify?.env?.get?.(name) ?? process.env[name] ?? '').trim();

function intEnv(name, fallback, min, max) {
  const n = Number.parseInt(read(name), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function serverEnv() {
  const url = read('SUPABASE_URL').replace(/\/+$/, '');
  const serviceKey = read('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) {
    console.error('[config] SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set');
    throw new HttpError(503, 'The portal is not fully configured yet. Please contact the ICT unit.');
  }
  return { url, serviceKey };
}

export function publicEnv() {
  return {
    supabaseUrl: read('SUPABASE_URL').replace(/\/+$/, ''),
    supabasePublishableKey: read('SUPABASE_PUBLISHABLE_KEY') || read('SUPABASE_ANON_KEY'),
  };
}

export function siteUrl(req) {
  const configured = read('SITE_URL').replace(/\/+$/, '');
  if (configured) return configured;
  // Deploy previews: fall back to Netlify's deploy URL, then the request origin.
  const fallback = read('DEPLOY_PRIME_URL') || read('URL');
  if (fallback) return fallback.replace(/\/+$/, '');
  return new URL(req.url).origin;
}

export function limits() {
  return {
    uploadMb: intEnv('ALLOWED_UPLOAD_MB', DEFAULT_LIMITS.uploadMb, 1, 5000),
    maxVideoSeconds: intEnv('MAX_VIDEO_SECONDS', DEFAULT_LIMITS.maxVideoSeconds, 5, 3600),
    maxFilesPerBatch: intEnv('MAX_FILES_PER_BATCH', DEFAULT_LIMITS.maxFilesPerBatch, 1, 200),
    signedUrlTtl: intEnv('SIGNED_URL_TTL_SECONDS', 900, 60, 3600),
  };
}

export function converterEnv() {
  return {
    provider: read('CONVERTER_PROVIDER').toLowerCase(), // 'gotenberg' | 'cloudconvert' | ''
    gotenbergUrl: read('GOTENBERG_URL').replace(/\/+$/, ''),
    gotenbergUser: read('GOTENBERG_USERNAME'),
    gotenbergPass: read('GOTENBERG_PASSWORD'),
    cloudConvertKey: read('CLOUDCONVERT_API_KEY'),
    cloudConvertSandbox: read('CLOUDCONVERT_SANDBOX') === 'true',
  };
}

export function converterEnabled() {
  const c = converterEnv();
  return (c.provider === 'gotenberg' && Boolean(c.gotenbergUrl)) || (c.provider === 'cloudconvert' && Boolean(c.cloudConvertKey));
}

export const BUCKET = 'media';
