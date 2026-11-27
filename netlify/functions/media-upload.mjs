// POST /api/media-upload — upload initiation, finalisation and processing status for activity files.
// Any active staff role. Files go straight from the browser to PRIVATE storage via one-time signed
// upload URLs; this function decides paths, enforces type/size, and verifies content before "ready".
//
// Actions
//   start       { activity_id, name, mime, size, caption?, position? } → { file, upload }
//   retry       { file_id }                                         → { file, upload }  (same path, upsert)
//   derivative  { file_id, mime: "image/webp", size }               → { upload }        (display image)
//   complete    { file_id, has_derivative?, meta? }                 → { file }          (verify + mark ready / start conversion)
//   reprocess   { file_id }                                         → { file }          (re-run Office conversion)
//   status      { file_ids: [] }                                    → { files }
import { handler, json, readJson, HttpError, requireUuid, optionalString } from './_lib/http.mjs';
import { requireStaff } from './_lib/auth.mjs';
import { BUCKET, limits, converterEnabled } from './_lib/env.mjs';
import { paths, verifyStoredType } from './_lib/storage.mjs';
import { classifyFile, KINDS } from '../../shared/media-policy.js';

const FILE_COLUMNS =
  'id, activity_id, source_path, display_path, original_name, mime_type, display_mime_type, kind, size_bytes, caption, position, processing_status, processing_error, page_count, media_seconds, width, height, created_at, processed_at';

async function loadFile(db, fileId) {
  const { data, error } = await db.from('activity_files').select(FILE_COLUMNS).eq('id', fileId).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, 'That file no longer exists. It may have been removed.');
  return data;
}

async function signedUpload(db, path) {
  const { data, error } = await db.storage.from(BUCKET).createSignedUploadUrl(path, { upsert: true });
  if (error || !data) {
    console.error('[media-upload] signed upload failed', error?.message);
    throw new HttpError(502, 'Storage is not responding. Please retry in a moment.');
  }
  return { signed_url: data.signedUrl, token: data.token, path: data.path || path };
}

async function setStatus(db, fileId, patch) {
  const { data, error } = await db.from('activity_files').update(patch).eq('id', fileId).select(FILE_COLUMNS).single();
  if (error) throw error;
  return data;
}

function finiteOrNull(n, max) {
  const v = Number(n);
  return Number.isFinite(v) && v >= 0 && v <= max ? v : null;
}

async function triggerConversion(req, fileId) {
  // Netlify background functions return 202 immediately and keep running for up to 15 minutes.
  const url = new URL('/.netlify/functions/convert-document-background', req.url);
  const res = await fetch(url, {
    method: 'POST',
    headers: { authorization: req.headers.get('authorization'), 'content-type': 'application/json' },
    body: JSON.stringify({ file_id: fileId }),
  });
  if (!res.ok && res.status !== 202) throw new Error(`background trigger ${res.status}`);
}

const actions = {
  async start(db, actor, body) {
    const activityId = requireUuid(body.activity_id, 'activity');
    const { uploadMb, maxFilesPerBatch } = limits();
    const check = classifyFile({ name: body.name, mime: body.mime, size: body.size }, { uploadMb });
    if (!check.ok) throw new HttpError(400, check.reason);

    const { data: activity, error } = await db.from('activities').select('id').eq('id', activityId).maybeSingle();
    if (error) throw error;
    if (!activity) throw new HttpError(404, 'Save the activity before adding files.');

    const { count } = await db.from('activity_files').select('id', { count: 'exact', head: true }).eq('activity_id', activityId);
    if ((count ?? 0) >= maxFilesPerBatch) throw new HttpError(400, `A batch can hold up to ${maxFilesPerBatch} files.`);

    const { data: last } = await db
      .from('activity_files').select('position').eq('activity_id', activityId).order('position', { ascending: false }).limit(1).maybeSingle();
    const position = Number.isInteger(body.position) ? body.position : (last?.position ?? 0) + 10;

    const id = crypto.randomUUID();
    const sourcePath = paths.original(activityId, id, check.ext);
    const { data: file, error: insertError } = await db
      .from('activity_files')
      .insert({
        id,
        activity_id: activityId,
        source_path: sourcePath,
        original_name: String(body.name).slice(0, 255),
        mime_type: check.mime,
        kind: check.kind,
        size_bytes: Number(body.size),
        caption: optionalString(body.caption, 'Caption', 300),
        position,
        processing_status: 'uploading',
        created_by: actor.id,
      })
      .select(FILE_COLUMNS)
      .single();
    if (insertError) throw insertError;
    return { file, upload: await signedUpload(db, sourcePath) };
  },

  async retry(db, _actor, body) {
    const file = await loadFile(db, requireUuid(body.file_id, 'file'));
    if (file.processing_status === 'ready') return { file, upload: null };
    const updated = await setStatus(db, file.id, { processing_status: 'uploading', processing_error: null });
    return { file: updated, upload: await signedUpload(db, file.source_path) };
  },

  async derivative(db, _actor, body) {
    const file = await loadFile(db, requireUuid(body.file_id, 'file'));
    if (file.kind !== KINDS.IMAGE) throw new HttpError(400, 'Only images have a display copy.');
    if (body.mime !== 'image/webp') throw new HttpError(400, 'Display copies must be WEBP.');
    const size = Number(body.size);
    if (!Number.isFinite(size) || size <= 0 || size > 25 * 1024 * 1024) throw new HttpError(400, 'Display copy is too large.');
    return { upload: await signedUpload(db, paths.display(file.activity_id, file.id, 'webp')) };
  },

  async complete(db, _actor, body, req) {
    const file = await loadFile(db, requireUuid(body.file_id, 'file'));
    if (file.processing_status === 'ready') return { file };
    if (file.processing_status === 'processing' && !body.force) return { file };

    const verified = await verifyStoredType(db, file.source_path, file.mime_type);
    if (!verified.ok) return { file: await setStatus(db, file.id, { processing_status: 'failed', processing_error: verified.reason }) };

    const meta = body.meta && typeof body.meta === 'object' ? body.meta : {};
    const { maxVideoSeconds } = limits();
    const patch = {
      width: finiteOrNull(meta.width, 20000),
      height: finiteOrNull(meta.height, 20000),
      page_count: finiteOrNull(meta.page_count, 2000),
      media_seconds: finiteOrNull(meta.media_seconds, 24 * 3600),
      processing_error: null,
    };

    if (file.kind === KINDS.VIDEO && patch.media_seconds && patch.media_seconds > maxVideoSeconds + 1) {
      return {
        file: await setStatus(db, file.id, {
          ...patch,
          processing_status: 'failed',
          processing_error: `Videos can be at most ${maxVideoSeconds} seconds long. Trim the clip and upload it again.`,
        }),
      };
    }

    if (file.kind === KINDS.IMAGE) {
      let displayPath = file.source_path;
      let displayMime = file.mime_type;
      if (body.has_derivative) {
        const candidate = paths.display(file.activity_id, file.id, 'webp');
        const ok = await verifyStoredType(db, candidate, 'image/webp');
        if (ok.ok) {
          displayPath = candidate;
          displayMime = 'image/webp';
        }
      }
      return { file: await setStatus(db, file.id, { ...patch, display_path: displayPath, display_mime_type: displayMime, processing_status: 'ready', processed_at: new Date().toISOString() }) };
    }

    if (file.kind === KINDS.PDF || file.kind === KINDS.VIDEO) {
      // PDFs are rendered page-by-page by pdf.js on the screen; MP4/WEBM/MOV(H.264) play natively.
      const displayMime = file.mime_type === 'video/quicktime' ? 'video/mp4' : file.mime_type;
      return { file: await setStatus(db, file.id, { ...patch, display_path: file.source_path, display_mime_type: displayMime, processing_status: 'ready', processed_at: new Date().toISOString() }) };
    }

    // Office documents → background conversion to PDF.
    if (!converterEnabled()) {
      return {
        file: await setStatus(db, file.id, {
          ...patch,
          processing_status: 'failed',
          processing_error: 'Document conversion is not configured yet. Export the file to PDF and upload the PDF, or ask ICT to enable the converter.',
        }),
      };
    }
    const processing = await setStatus(db, file.id, { ...patch, processing_status: 'processing' });
    try {
      await triggerConversion(req, file.id);
    } catch (err) {
      console.error('[media-upload] conversion trigger failed', err.message);
      return { file: await setStatus(db, file.id, { processing_status: 'failed', processing_error: 'Conversion could not start. Use “Retry” to try again.' }) };
    }
    return { file: processing };
  },

  async reprocess(db, actor, body, req) {
    const file = await loadFile(db, requireUuid(body.file_id, 'file'));
    if (file.processing_status === 'ready') return { file };
    return actions.complete(db, actor, { file_id: file.id, has_derivative: body.has_derivative, force: true }, req);
  },

  async status(db, _actor, body) {
    const ids = Array.isArray(body.file_ids) ? body.file_ids.slice(0, 100).map((id) => requireUuid(id, 'file')) : [];
    if (!ids.length) return { files: [] };
    const { data, error } = await db.from('activity_files').select(FILE_COLUMNS).in('id', ids);
    if (error) throw error;
    return { files: data };
  },
};

export default handler(['POST'], async (req) => {
  const { profile, db } = await requireStaff(req);
  const body = await readJson(req);
  const action = actions[body.action];
  if (!action) throw new HttpError(400, 'Unknown action.');
  return json(200, await action(db, profile, body, req));
});

export const config = { path: '/api/media-upload' };
