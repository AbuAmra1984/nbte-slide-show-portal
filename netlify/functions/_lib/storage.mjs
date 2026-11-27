import { BUCKET } from './env.mjs';
import { signatureMatches } from '../../../shared/media-policy.js';

export const paths = {
  original: (activityId, fileId, ext) => `originals/${activityId}/${fileId}.${ext}`,
  display: (activityId, fileId, ext) => `display/${activityId}/${fileId}.${ext}`,
  permanent: (slideId, name) => `permanent/slide-${slideId}/${name}`,
};

/** Read the first bytes of a stored object (via a 60-second signed URL + Range request). */
export async function readHead(db, path, bytes = 64) {
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(path, 60);
  if (error || !data?.signedUrl) return null;
  const res = await fetch(data.signedUrl, { headers: { range: `bytes=0-${bytes - 1}` } });
  if (!res.ok && res.status !== 206) return null;
  const buf = new Uint8Array(await res.arrayBuffer());
  return buf.subarray(0, bytes);
}

/** Server-side content check: the stored bytes must match the declared MIME type. */
export async function verifyStoredType(db, path, mime) {
  const head = await readHead(db, path);
  if (!head) return { ok: false, reason: 'The uploaded file could not be found. Please retry the upload.' };
  if (!signatureMatches(mime, head)) {
    return { ok: false, reason: 'The file content does not match its type. Please re-export it and upload again.' };
  }
  return { ok: true };
}

export async function removeObjects(db, list) {
  const clean = [...new Set(list.filter(Boolean))];
  if (!clean.length) return;
  const { error } = await db.storage.from(BUCKET).remove(clean);
  if (error) console.error('[storage] remove failed', error.message);
}
