// POST /api/media-delete — delete a file or a whole activity, including its private storage objects.
// Any active staff role. Audited. { file_id } | { activity_id }
import { handler, json, readJson, HttpError, requireUuid } from './_lib/http.mjs';
import { requireStaff } from './_lib/auth.mjs';
import { audit } from './_lib/audit.mjs';
import { removeObjects, paths } from './_lib/storage.mjs';

export default handler(['POST'], async (req) => {
  const { profile, db } = await requireStaff(req);
  const body = await readJson(req);

  if (body.file_id) {
    const id = requireUuid(body.file_id, 'file');
    const { data: file, error } = await db.from('activity_files').select('id, activity_id, source_path, display_path, original_name').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!file) return json(200, { ok: true });
    await removeObjects(db, [file.source_path, file.display_path, paths.display(file.activity_id, file.id, 'webp')]);
    const { error: delError } = await db.from('activity_files').delete().eq('id', id);
    if (delError) throw delError;
    await audit(db, profile, 'file.deleted', 'activity_file', id, { activity_id: file.activity_id, name: file.original_name });
    return json(200, { ok: true });
  }

  if (body.activity_id) {
    const id = requireUuid(body.activity_id, 'activity');
    const { data: activity, error } = await db.from('activities').select('id, title, state').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!activity) return json(200, { ok: true });
    const { data: files } = await db.from('activity_files').select('id, source_path, display_path').eq('activity_id', id);
    await removeObjects(db, (files || []).flatMap((f) => [f.source_path, f.display_path, paths.display(id, f.id, 'webp')]));
    const { error: delError } = await db.from('activities').delete().eq('id', id);
    if (delError) throw delError;
    await audit(db, profile, 'activity.deleted', 'activity', id, { title: activity.title, state: activity.state, files: files?.length ?? 0 });
    return json(200, { ok: true });
  }

  throw new HttpError(400, 'Nothing to delete.');
});

export const config = { path: '/api/media-delete' };
