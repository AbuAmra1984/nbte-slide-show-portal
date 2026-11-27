// GET /api/screen-feed — PUBLIC playlist for the smart screen.
// Returns ONLY: the two permanent slides, then activities that are published AND inside their
// schedule window, with files that finished processing. Media is delivered as short-lived signed
// URLs to the private bucket; drafts, originals of Office files and unpublished items are never signed.
import { handler, json } from './_lib/http.mjs';
import { adminClient } from './_lib/supabase-admin.mjs';
import { BUCKET, limits } from './_lib/env.mjs';
import { isLive, isBatchReady, playableFiles, TIMEZONE } from '../../shared/schedule.js';

const FALLBACK_SLIDES = [
  { id: 1, title: 'Welcome to NBTE', subtitle: 'National Board for Technical Education' },
  { id: 2, title: 'Promoting Quality Technical Education', subtitle: 'Skills · Standards · National Development' },
];

/** Pure function so it can be unit-tested without Supabase. */
export async function buildFeed({ activities = [], slides = [], sign, now = new Date(), ttl }) {
  const live = activities
    .filter((a) => isLive(a, now) && isBatchReady(a.activity_files || []))
    .map((a) => ({ ...a, files: playableFiles(a.activity_files || []) }))
    .filter((a) => a.files.length > 0)
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));

  const fixed = FALLBACK_SLIDES.map((base) => ({ ...base, ...(slides.find((s) => Number(s.id) === base.id) || {}) }));
  const toSign = [...fixed.map((s) => s.image_path), ...live.flatMap((a) => a.files.map((f) => f.display_path))].filter(Boolean);
  const urls = toSign.length ? await sign([...new Set(toSign)], ttl) : new Map();

  return {
    server_time: now.toISOString(),
    timezone: TIMEZONE,
    ttl_seconds: ttl,
    refresh_after_seconds: Math.max(60, Math.floor(ttl * 0.6)),
    permanent: fixed.map((s) => ({
      id: Number(s.id),
      title: base(s).title,
      subtitle: s.subtitle || '',
      alt_text: s.alt_text || '',
      image_url: (s.image_path && urls.get(s.image_path)) || null,
    })),
    activities: live
      .map((a) => ({
        id: a.id,
        title: a.title,
        description: a.description || '',
        event_date: a.event_date,
        location: a.location || '',
        duration_seconds: a.duration_seconds || 8,
        items: a.files
          .map((f) => ({
            id: f.id,
            kind: f.kind,
            mime: f.display_mime_type || f.mime_type,
            caption: f.caption || '',
            page_count: f.page_count || null,
            url: urls.get(f.display_path) || null,
          }))
          .filter((i) => i.url),
      }))
      .filter((a) => a.items.length),
  };

  function base(s) {
    return FALLBACK_SLIDES.find((f) => f.id === Number(s.id)) || s;
  }
}

export default handler(['GET'], async () => {
  const db = adminClient();
  const now = new Date();
  const nowIso = now.toISOString();
  const { signedUrlTtl } = limits();

  const [{ data: activities, error }, { data: slides }] = await Promise.all([
    db
      .from('activities')
      .select('id, title, description, event_date, location, duration_seconds, position, state, starts_at, expires_at, activity_files(id, kind, mime_type, display_mime_type, display_path, caption, position, processing_status, page_count)')
      .eq('state', 'published')
      .or(`starts_at.is.null,starts_at.lte.${nowIso}`)
      .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
      .order('position', { ascending: true })
      .limit(200),
    db.from('permanent_slides').select('id, title, subtitle, image_path, alt_text').in('id', [1, 2]),
  ]);
  if (error) throw error;

  const sign = async (pathList, ttl) => {
    const { data, error: signError } = await db.storage.from(BUCKET).createSignedUrls(pathList, ttl);
    if (signError) console.error('[screen-feed] sign failed', signError.message);
    return new Map((data || []).filter((d) => d.signedUrl && !d.error).map((d) => [d.path, d.signedUrl]));
  };

  const feed = await buildFeed({ activities: activities || [], slides: slides || [], sign, now, ttl: signedUrlTtl });
  return json(200, feed);
});

export const config = { path: '/api/screen-feed' };
