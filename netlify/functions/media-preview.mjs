// POST /api/media-preview — short-lived signed URLs so STAFF can preview drafts in the admin.
// { file_ids: [] } → { urls: { [file_id]: { display, source } } }
import { handler, json, readJson, requireUuid } from './_lib/http.mjs';
import { requireStaff } from './_lib/auth.mjs';
import { BUCKET } from './_lib/env.mjs';

const TTL = 300;

export default handler(['POST'], async (req) => {
  const { db } = await requireStaff(req);
  const body = await readJson(req);
  const ids = Array.isArray(body.file_ids) ? body.file_ids.slice(0, 100).map((id) => requireUuid(id, 'file')) : [];
  if (!ids.length) return json(200, { urls: {} });

  const { data: files, error } = await db.from('activity_files').select('id, source_path, display_path').in('id', ids);
  if (error) throw error;
  const allPaths = [...new Set(files.flatMap((f) => [f.display_path, f.source_path]).filter(Boolean))];
  const signed = new Map();
  if (allPaths.length) {
    const { data } = await db.storage.from(BUCKET).createSignedUrls(allPaths, TTL);
    for (const s of data || []) if (s.signedUrl && !s.error) signed.set(s.path, s.signedUrl);
  }
  const urls = {};
  for (const f of files) urls[f.id] = { display: signed.get(f.display_path) || null, source: signed.get(f.source_path) || null };
  return json(200, { urls, ttl: TTL });
});

export const config = { path: '/api/media-preview' };
