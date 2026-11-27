// POST /api/permanent-slide — replace the IMAGE of permanent slide 1 or 2. SUPER ADMINISTRATOR ONLY.
// Positions and titles are fixed (also enforced by a database trigger).
// Actions: list | upload_url { slide_id, name, mime, size } | commit { slide_id, path, alt_text } | update_alt | reset
import { handler, json, readJson, HttpError, optionalString } from './_lib/http.mjs';
import { requireStaff } from './_lib/auth.mjs';
import { audit } from './_lib/audit.mjs';
import { BUCKET, limits } from './_lib/env.mjs';
import { paths, verifyStoredType, removeObjects } from './_lib/storage.mjs';
import { classifyFile, KINDS } from '../../shared/media-policy.js';
import { ROLES } from '../../shared/roles.js';

function slideId(value) {
  const n = Number(value);
  if (n !== 1 && n !== 2) throw new HttpError(400, 'Only permanent slides 1 and 2 exist.');
  return n;
}

async function loadSlide(db, id) {
  const { data, error } = await db.from('permanent_slides').select('id, title, subtitle, image_path, previous_image_path, alt_text, updated_at, updated_by').eq('id', id).single();
  if (error) throw error;
  return data;
}

const actions = {
  async list(db) {
    const { data, error } = await db.from('permanent_slides').select('id, title, subtitle, image_path, alt_text, updated_at, updated_by').order('id');
    if (error) throw error;
    const withImages = data.filter((s) => s.image_path).map((s) => s.image_path);
    const urls = new Map();
    if (withImages.length) {
      const { data: signed } = await db.storage.from(BUCKET).createSignedUrls(withImages, 300);
      for (const s of signed || []) if (s.signedUrl) urls.set(s.path, s.signedUrl);
    }
    return { slides: data.map((s) => ({ ...s, image_url: urls.get(s.image_path) || null })) };
  },

  async upload_url(db, _actor, body) {
    const id = slideId(body.slide_id);
    const check = classifyFile({ name: body.name, mime: body.mime, size: body.size }, { uploadMb: Math.min(limits().uploadMb, 25) });
    if (!check.ok) throw new HttpError(400, check.reason);
    if (check.kind !== KINDS.IMAGE) throw new HttpError(400, 'Permanent slides take a JPEG, PNG or WEBP image.');
    const path = paths.permanent(id, `${crypto.randomUUID()}.${check.ext}`);
    const { data, error } = await db.storage.from(BUCKET).createSignedUploadUrl(path);
    if (error) throw error;
    return { upload: { signed_url: data.signedUrl, token: data.token, path }, mime: check.mime };
  },

  async commit(db, actor, body) {
    const id = slideId(body.slide_id);
    const path = String(body.path || '');
    if (!path.startsWith(`permanent/slide-${id}/`) || path.includes('..')) throw new HttpError(400, 'That image does not belong to this slide.');
    const ext = path.split('.').pop();
    const mime = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[ext];
    if (!mime) throw new HttpError(400, 'Unsupported image type.');
    const verified = await verifyStoredType(db, path, mime);
    if (!verified.ok) throw new HttpError(400, verified.reason);

    const current = await loadSlide(db, id);
    // Keep the immediately previous image for quick rollback; remove the one before it.
    if (current.previous_image_path && current.previous_image_path !== path) await removeObjects(db, [current.previous_image_path]);
    const { error } = await db
      .from('permanent_slides')
      .update({
        image_path: path,
        previous_image_path: current.image_path,
        alt_text: optionalString(body.alt_text, 'Description', 200) ?? current.alt_text,
        updated_by: actor.id,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id);
    if (error) throw error;
    await audit(db, actor, 'permanent_slide.image_replaced', 'permanent_slide', id, { title: current.title, previous: current.image_path, next: path });
    return { ok: true };
  },

  async update_alt(db, actor, body) {
    const id = slideId(body.slide_id);
    const alt = optionalString(body.alt_text, 'Description', 200);
    const { error } = await db.from('permanent_slides').update({ alt_text: alt, updated_by: actor.id, updated_at: new Date().toISOString() }).eq('id', id);
    if (error) throw error;
    await audit(db, actor, 'permanent_slide.alt_updated', 'permanent_slide', id, { alt_text: alt });
    return { ok: true };
  },

  async restore_previous(db, actor, body) {
    const id = slideId(body.slide_id);
    const current = await loadSlide(db, id);
    if (!current.previous_image_path) throw new HttpError(400, 'There is no previous image to restore.');
    const { error } = await db
      .from('permanent_slides')
      .update({ image_path: current.previous_image_path, previous_image_path: current.image_path, updated_by: actor.id, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw error;
    await audit(db, actor, 'permanent_slide.image_restored', 'permanent_slide', id, { restored: current.previous_image_path });
    return { ok: true };
  },

  async reset(db, actor, body) {
    const id = slideId(body.slide_id);
    const current = await loadSlide(db, id);
    const { error } = await db
      .from('permanent_slides')
      .update({ image_path: null, previous_image_path: current.image_path, updated_by: actor.id, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw error;
    await audit(db, actor, 'permanent_slide.reset_to_design', 'permanent_slide', id, { previous: current.image_path });
    return { ok: true };
  },
};

export default handler(['POST'], async (req) => {
  const { profile, db } = await requireStaff(req, { roles: [ROLES.SUPER_ADMIN] });
  const body = await readJson(req);
  const action = actions[body.action];
  if (!action) throw new HttpError(400, 'Unknown action.');
  return json(200, await action(db, profile, body, req));
});

export const config = { path: '/api/permanent-slide' };
