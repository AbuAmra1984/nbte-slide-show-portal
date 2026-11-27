#!/usr/bin/env node
// Copies media from the starter's PUBLIC `activity-files` bucket into the PRIVATE `media` bucket and
// links each activity_files row to its new private path. NOTHING is deleted from the old bucket.
//
//   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/migrate-public-media.mjs --dry-run
//   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/migrate-public-media.mjs
//
// Options: --legacy-bucket=activity-files  --legacy-column=<column holding the old path or URL>
// Safe to re-run: rows that already have source_path are skipped.
import { createClient } from '@supabase/supabase-js';
import { ALLOWED_TYPES, extensionOf } from '../shared/media-policy.js';

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const DRY = Boolean(args['dry-run']);
const LEGACY_BUCKET = args['legacy-bucket'] || 'activity-files';
const CANDIDATE_COLUMNS = args['legacy-column'] ? [args['legacy-column']] : ['legacy_path', 'file_path', 'storage_path', 'path', 'file_url', 'url', 'public_url'];

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in your shell (never commit them).');
  process.exit(1);
}
const db = createClient(url, key, { auth: { persistSession: false } });

function legacyObjectPath(row) {
  for (const col of CANDIDATE_COLUMNS) {
    const v = row[col];
    if (!v || typeof v !== 'string') continue;
    const m = v.match(new RegExp(`/storage/v1/object/(?:public|sign)/${LEGACY_BUCKET}/([^?]+)`));
    if (m) return decodeURIComponent(m[1]);
    if (!/^https?:/.test(v)) return v.replace(new RegExp(`^${LEGACY_BUCKET}/`), '');
  }
  return null;
}

async function copy(fromPath, toPath, contentType) {
  const { data, error } = await db.storage.from(LEGACY_BUCKET).download(fromPath);
  if (error) throw new Error(`download ${fromPath}: ${error.message}`);
  const { error: upErr } = await db.storage.from('media').upload(toPath, data, { contentType, upsert: true });
  if (upErr) throw new Error(`upload ${toPath}: ${upErr.message}`);
}

const { data: rows, error } = await db.from('activity_files').select('*').is('source_path', null);
if (error) { console.error('Could not read activity_files. Did you run the migrations?', error.message); process.exit(1); }

let ok = 0, skipped = 0, failed = 0;
console.log(`${DRY ? '[dry run] ' : ''}${rows.length} file row(s) without a private path.`);
for (const row of rows) {
  const from = legacyObjectPath(row);
  const ext = extensionOf(from || row.original_name || '');
  const type = ALLOWED_TYPES[ext];
  if (!from || !type) {
    console.warn(`  – skip ${row.id}: no usable legacy path/type (${from || 'none'})`);
    skipped++;
    continue;
  }
  const to = `originals/${row.activity_id}/${row.id}.${ext}`;
  console.log(`  ${DRY ? 'would copy' : 'copy'} ${LEGACY_BUCKET}/${from} → media/${to}`);
  if (DRY) { ok++; continue; }
  try {
    await copy(from, to, type.mime);
    const isOffice = type.kind === 'office';
    const { error: updErr } = await db.from('activity_files').update({
      legacy_path: from,
      source_path: to,
      display_path: isOffice ? null : to,
      mime_type: type.mime,
      display_mime_type: isOffice ? null : (type.mime === 'video/quicktime' ? 'video/mp4' : type.mime),
      kind: type.kind,
      original_name: row.original_name || from.split('/').pop(),
      processing_status: isOffice ? 'failed' : 'ready',
      processing_error: isOffice ? 'Migrated from the old portal. Press “Retry” in the admin to convert this document.' : null,
    }).eq('id', row.id);
    if (updErr) throw new Error(updErr.message);
    ok++;
  } catch (e) {
    console.error(`  ✗ ${row.id}: ${e.message}`);
    failed++;
  }
}

// Permanent slides: starter may have stored a public URL in image_url.
const { data: slides } = await db.from('permanent_slides').select('*');
for (const s of slides || []) {
  if (s.image_path || !s.image_url) continue;
  const from = legacyObjectPath({ url: s.image_url });
  const ext = extensionOf(from || '');
  if (!from || !['jpg', 'jpeg', 'png', 'webp'].includes(ext)) continue;
  const to = `permanent/slide-${s.id}/migrated.${ext}`;
  console.log(`  ${DRY ? 'would copy' : 'copy'} slide ${s.id}: ${from} → media/${to}`);
  if (DRY) continue;
  try {
    await copy(from, to, ALLOWED_TYPES[ext].mime);
    await db.from('permanent_slides').update({ image_path: to }).eq('id', s.id);
  } catch (e) { console.error(`  ✗ slide ${s.id}: ${e.message}`); failed++; }
}

console.log(`\nDone. ${ok} copied${DRY ? ' (dry run)' : ''}, ${skipped} skipped, ${failed} failed.`);
if (failed) console.log('Fix the failures and re-run. Do NOT run the lockdown SQL until failures are 0.');
process.exit(failed ? 1 : 0);
