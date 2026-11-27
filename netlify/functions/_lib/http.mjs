// HTTP helpers for Netlify Functions (v2 / Web API Request & Response).

/** An error whose message is safe to show to staff. Everything else becomes a generic message. */
export class HttpError extends Error {
  constructor(status, publicMessage, code) {
    super(publicMessage);
    this.status = status;
    this.publicMessage = publicMessage;
    this.code = code;
  }
}

const SECURITY_HEADERS = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};

export function json(status, body, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...SECURITY_HEADERS, ...extraHeaders },
  });
}

export async function readJson(req, maxBytes = 64 * 1024) {
  const text = await req.text();
  if (text.length > maxBytes) throw new HttpError(413, 'Request is too large.');
  if (!text) return {};
  try {
    const value = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('not an object');
    return value;
  } catch {
    throw new HttpError(400, 'The request could not be read.');
  }
}

/** Wrap a handler: method allow-list, uniform error handling, never leak provider errors. */
export function handler(methods, fn) {
  return async (req, context) => {
    if (!methods.includes(req.method)) {
      return json(405, { error: 'Method not allowed.' }, { allow: methods.join(', ') });
    }
    try {
      return await fn(req, context);
    } catch (err) {
      if (err instanceof HttpError) {
        return json(err.status, { error: err.publicMessage, code: err.code });
      }
      // Log details server-side only (visible in Netlify function logs).
      console.error('[function error]', err && (err.stack || err.message || err));
      return json(500, { error: 'Something went wrong on our side. Please try again in a moment.' });
    }
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function requireUuid(value, label = 'id') {
  if (typeof value !== 'string' || !UUID_RE.test(value)) throw new HttpError(400, `A valid ${label} is required.`);
  return value.toLowerCase();
}

export function requireString(value, label, { min = 1, max = 200 } = {}) {
  const v = typeof value === 'string' ? value.trim() : '';
  if (v.length < min || v.length > max) {
    throw new HttpError(400, `${label} must be between ${min} and ${max} characters.`);
  }
  return v;
}

export function optionalString(value, label, max = 300) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw new HttpError(400, `${label} is not valid.`);
  const v = value.trim();
  if (v.length > max) throw new HttpError(400, `${label} must be ${max} characters or fewer.`);
  return v || null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export function requireEmail(value) {
  const v = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!EMAIL_RE.test(v) || v.length > 254) throw new HttpError(400, 'Enter a valid email address.');
  return v;
}
