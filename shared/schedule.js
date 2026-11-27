// Publication / schedule rules shared by the public feed and the admin dashboard.
export const TIMEZONE = 'Africa/Lagos';

export const ACTIVITY_STATES = Object.freeze(['draft', 'published', 'unpublished']);

/** True when an activity should be visible on the public screen at `now`. */
export function isLive(activity, now = new Date()) {
  if (!activity || activity.state !== 'published') return false;
  const t = now.getTime();
  if (activity.starts_at && new Date(activity.starts_at).getTime() > t) return false;
  if (activity.expires_at && new Date(activity.expires_at).getTime() <= t) return false;
  return true;
}

/**
 * Human status used across the admin UI.
 * live | scheduled | expired | draft | unpublished
 */
export function scheduleStatus(activity, now = new Date()) {
  if (!activity) return 'draft';
  if (activity.state === 'draft') return 'draft';
  if (activity.state === 'unpublished') return 'unpublished';
  const t = now.getTime();
  if (activity.starts_at && new Date(activity.starts_at).getTime() > t) return 'scheduled';
  if (activity.expires_at && new Date(activity.expires_at).getTime() <= t) return 'expired';
  return 'live';
}

export const PENDING_FILE_STATES = Object.freeze(['pending', 'uploading', 'uploaded', 'processing']);

/** Files the public screen may play: ready, and with a display derivative. */
export function playableFiles(files = []) {
  return files
    .filter((f) => f && f.processing_status === 'ready' && f.display_path)
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
}

/** A batch with files still being prepared is held back so it never plays half-processed. */
export function isBatchReady(files = []) {
  return !files.some((f) => PENDING_FILE_STATES.includes(f.processing_status));
}

/** Lagos-local parts for clocks; uses Intl so it is independent of the device's own timezone. */
export function lagosParts(date = new Date(), locale = 'en-NG') {
  const fmt = (opts) => new Intl.DateTimeFormat(locale, { timeZone: TIMEZONE, ...opts }).format(date);
  return {
    weekday: fmt({ weekday: 'long' }),
    date: fmt({ day: 'numeric', month: 'long', year: 'numeric' }),
    time: fmt({ hour: '2-digit', minute: '2-digit', hour12: true }),
    seconds: fmt({ second: '2-digit' }).padStart(2, '0'),
  };
}

/** Convert a value from <input type="datetime-local"> (interpreted as Lagos time, UTC+1, no DST) to ISO. */
export function lagosLocalToIso(value) {
  if (!value) return null;
  // Africa/Lagos is a fixed UTC+01:00 offset with no daylight saving.
  const iso = new Date(`${value}:00+01:00`);
  return Number.isNaN(iso.getTime()) ? null : iso.toISOString();
}

/** Convert an ISO timestamp to a datetime-local value in Lagos time. */
export function isoToLagosLocal(iso) {
  if (!iso) return '';
  const d = new Date(new Date(iso).getTime() + 60 * 60 * 1000);
  return d.toISOString().slice(0, 16);
}

export function formatEventDate(dateStr, locale = 'en-NG') {
  if (!dateStr) return '';
  const d = new Date(`${dateStr}T12:00:00+01:00`);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(locale, { timeZone: TIMEZONE, day: 'numeric', month: 'long', year: 'numeric' }).format(d);
}
