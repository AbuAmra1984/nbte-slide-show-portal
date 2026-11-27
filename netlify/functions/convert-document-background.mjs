// Background function (Netlify runs *-background functions asynchronously for up to 15 minutes).
// Converts an uploaded DOC/DOCX/PPT/PPTX to PDF and stores it as the file's display derivative.
// The caller's JWT is re-verified here; this is not an anonymous entry point.
import { handler, json, readJson, requireUuid } from './_lib/http.mjs';
import { requireStaff } from './_lib/auth.mjs';
import { BUCKET } from './_lib/env.mjs';
import { paths } from './_lib/storage.mjs';
import { convertToPdf, estimatePdfPages, ConversionError } from './_lib/converter.mjs';

export default handler(['POST'], async (req) => {
  const { db } = await requireStaff(req);
  const { file_id } = await readJson(req);
  const fileId = requireUuid(file_id, 'file');

  const { data: file } = await db.from('activity_files').select('id, activity_id, kind, source_path, original_name').eq('id', fileId).maybeSingle();
  if (!file || file.kind !== 'office') return json(200, { ok: false });

  const fail = (message) =>
    db.from('activity_files').update({ processing_status: 'failed', processing_error: message }).eq('id', fileId);

  try {
    await db.from('activity_files').update({ processing_status: 'processing', processing_error: null }).eq('id', fileId);
    // 30 minutes is plenty for the converter to fetch the original; it is never exposed to the public.
    const { data: signed, error: signError } = await db.storage.from(BUCKET).createSignedUrl(file.source_path, 1800);
    if (signError) throw new ConversionError('The original file is missing. Please upload it again.', signError.message);

    const pdf = await convertToPdf({ sourceUrl: signed.signedUrl, filename: file.original_name || 'document' });
    const displayPath = paths.display(file.activity_id, file.id, 'pdf');
    const { error: upError } = await db.storage.from(BUCKET).upload(displayPath, pdf, { contentType: 'application/pdf', upsert: true });
    if (upError) throw new ConversionError('The converted pages could not be saved. Please retry.', upError.message);

    await db
      .from('activity_files')
      .update({
        display_path: displayPath,
        display_mime_type: 'application/pdf',
        page_count: estimatePdfPages(pdf),
        processing_status: 'ready',
        processing_error: null,
        processed_at: new Date().toISOString(),
      })
      .eq('id', fileId);
    return json(200, { ok: true });
  } catch (err) {
    console.error('[convert] failed', fileId, err?.message);
    await fail(err instanceof ConversionError ? err.publicMessage : 'Conversion failed. Use “Retry” to try again, or upload a PDF instead.');
    return json(200, { ok: false });
  }
});
