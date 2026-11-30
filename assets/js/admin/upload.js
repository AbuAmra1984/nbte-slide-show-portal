// Resilient batch upload queue.
// Stages shown to staff: Queued → Preparing → Uploading → Processing → Ready | Failed.
// A failed file can be retried on its own; successful files in the same batch are never lost.
import { api, ApiError } from '../lib/api.js';
import { loadConfig } from '../lib/config.js';
import { classifyFile, KINDS } from '../../../shared/media-policy.js';

const CONCURRENCY = 2;
const MAX_DERIVATIVE_EDGE = 2560;
const POLL_MS = 3000;
const POLL_LIMIT_MS = 15 * 60 * 1000;

export const STAGE_LABEL = {
  queued: 'Queued',
  preparing: 'Preparing',
  uploading: 'Uploading',
  processing: 'Processing',
  ready: 'Ready',
  failed: 'Failed',
};

export class UploadQueue {
  /**
   * @param {{ activityId: () => Promise<string>, onChange: (item) => void }} opts
   */
  constructor({ activityId, onChange }) {
    this.getActivityId = activityId;
    this.onChange = onChange;
    this.items = [];
    this.active = 0;
  }

  async add(fileList) {
    const cfg = await loadConfig();
    const added = [];
    for (const file of fileList) {
      const item = { key: crypto.randomUUID(), file, name: file.name, size: file.size, stage: 'queued', progress: 0, error: '', fileId: null, row: null, caption: '' };
      const check = classifyFile({ name: file.name, mime: file.type, size: file.size }, { uploadMb: cfg.uploadMb || 50 });
      if (!check.ok) {
        item.stage = 'failed';
        item.error = check.reason;
        item.permanentError = true; // cannot be retried; the file itself is not allowed
      } else {
        item.kind = check.kind;
        item.mime = check.mime;
      }
      this.items.push(item);
      added.push(item);
      this.onChange(item);
    }
    this.pump();
    return added;
  }

  retry(key) {
    const item = this.items.find((i) => i.key === key);
    if (!item || item.permanentError) return;
    item.stage = 'queued';
    item.error = '';
    item.progress = 0;
    this.onChange(item);
    this.pump();
  }

  remove(key) {
    const item = this.items.find((i) => i.key === key);
    if (item?.xhr) item.xhr.abort();
    this.items = this.items.filter((i) => i.key !== key);
  }

  get busy() {
    return this.items.some((i) => ['queued', 'preparing', 'uploading', 'processing'].includes(i.stage));
  }

  pump() {
    while (this.active < CONCURRENCY) {
      const next = this.items.find((i) => i.stage === 'queued');
      if (!next) return;
      this.active += 1;
      // Claim the item synchronously so the loop cannot start the same file twice.
      this.set(next, { stage: 'preparing', progress: 0 });
      this.run(next).finally(() => {
        this.active -= 1;
        this.pump();
      });
    }
  }

  set(item, patch) {
    Object.assign(item, patch);
    this.onChange(item);
  }

  async run(item) {
    const cfg = await loadConfig();
    try {
      // 1. Preparing: read metadata and build a display copy for images.
      const meta = await readMeta(item, cfg);
      let derivative = null;
      if (item.kind === KINDS.IMAGE) derivative = await makeDerivative(item.file).catch(() => null);

      // 2. Uploading original (new row, or same row/path on retry)
      const activityId = await this.getActivityId();
      const started = item.fileId
        ? await api('/api/media-upload', { action: 'retry', file_id: item.fileId })
        : await api('/api/media-upload', { action: 'start', activity_id: activityId, name: item.name, mime: item.mime, size: item.size, caption: item.caption || null });
      this.set(item, { fileId: started.file.id, row: started.file, stage: 'uploading' });
      if (started.upload) {
        await putSigned(started.upload.signed_url, item.file, item.mime, cfg, (p) => this.set(item, { progress: Math.round(p * (derivative ? 85 : 97)) }), item);
      }

      // 3. Display derivative (images only — failure here is not fatal)
      let hasDerivative = false;
      if (derivative) {
        try {
          const d = await api('/api/media-upload', { action: 'derivative', file_id: item.fileId, mime: 'image/webp', size: derivative.size });
          await putSigned(d.upload.signed_url, derivative, 'image/webp', cfg, (p) => this.set(item, { progress: 85 + Math.round(p * 12) }), item);
          hasDerivative = true;
        } catch {
          /* fall back to the original as display */
        }
      }

      // 4. Server verification + processing
      this.set(item, { stage: 'processing', progress: 100 });
      let { file } = await api('/api/media-upload', { action: 'complete', file_id: item.fileId, has_derivative: hasDerivative, meta });
      const deadline = Date.now() + POLL_LIMIT_MS;
      while (file.processing_status === 'processing' && Date.now() < deadline) {
        await sleep(POLL_MS);
        ({ files: [file] } = await api('/api/media-upload', { action: 'status', file_ids: [item.fileId] }));
        if (!file) throw new Error('This file was removed.');
      }
      if (file.processing_status === 'processing') {
        throw new Error('Conversion is taking longer than expected. It will keep going in the background — check back shortly or retry.');
      }
      if (file.processing_status !== 'ready') {
        this.set(item, { row: file, stage: 'failed', error: file.processing_error || 'Processing failed.' });
        return;
      }
      this.set(item, { row: file, stage: 'ready', progress: 100 });
    } catch (err) {
      if (err?.name === 'AbortError') return;
      this.set(item, { stage: 'failed', error: friendly(err), permanentError: err instanceof ApiError && err.status === 400 && !item.fileId });
    }
  }
}

function friendly(err) {
  if (err instanceof ApiError) return err.message;
  return err?.message || 'The upload did not finish. Check the connection and retry.';
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** PUT to a Supabase signed upload URL with real progress events (fetch has no upload progress). */
function putSigned(url, blob, mime, cfg, onProgress, item) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    item.xhr = xhr;
    xhr.open('PUT', url);
    xhr.setRequestHeader('x-upsert', 'true');
    if (cfg.supabasePublishableKey) xhr.setRequestHeader('apikey', cfg.supabasePublishableKey);
    xhr.timeout = 30 * 60 * 1000;
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      item.xhr = null;
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      if (xhr.status === 413) return reject(new Error('This file is larger than storage allows.'));
      if (xhr.status === 400 || xhr.status === 415) return reject(new Error('Storage rejected this file type.'));
      if (xhr.status === 401 || xhr.status === 403) return reject(new Error('The upload link expired. Press Retry.'));
      reject(new Error('The upload was interrupted. Press Retry.'));
    };
    xhr.onerror = () => { item.xhr = null; reject(new Error('Connection lost during upload. Press Retry.')); };
    xhr.ontimeout = () => { item.xhr = null; reject(new Error('The upload timed out. Press Retry.')); };
    xhr.onabort = () => { item.xhr = null; const e = new Error('aborted'); e.name = 'AbortError'; reject(e); };
    const form = new FormData();
    form.append('cacheControl', '3600');
    form.append('', new File([blob], 'upload', { type: mime }));
    xhr.send(form);
  });
}

async function readMeta(item, cfg) {
  if (item.kind === KINDS.VIDEO) {
    const seconds = await videoDuration(item.file);
    if (seconds && seconds > (cfg.maxVideoSeconds || 180) + 1) {
      const err = new Error(`This video is ${Math.round(seconds)} seconds long. The limit is ${cfg.maxVideoSeconds || 180} seconds — trim it and upload again.`);
      item.permanentError = true;
      throw err;
    }
    return { media_seconds: seconds || null };
  }
  if (item.kind === KINDS.PDF) {
    try {
      const lib = await import('pdfjs-dist');
      const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
      lib.GlobalWorkerOptions.workerSrc = worker.default;
      const doc = await lib.getDocument({ data: new Uint8Array(await item.file.arrayBuffer()), isEvalSupported: false }).promise;
      const pages = doc.numPages;
      doc.destroy();
      return { page_count: pages };
    } catch {
      throw new Error('This PDF could not be opened. It may be damaged or password-protected.');
    }
  }
  return {};
}

function videoDuration(file) {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    v.preload = 'metadata';
    const url = URL.createObjectURL(file);
    const done = (val) => { URL.revokeObjectURL(url); resolve(val); };
    v.onloadedmetadata = () => done(Number.isFinite(v.duration) ? v.duration : null);
    v.onerror = () => done(null); // e.g. MOV codecs Chrome can't read; server/screen still handle it
    setTimeout(() => done(null), 8000);
    v.src = url;
  });
}

/** Resize to a sharp, screen-sized WEBP (EXIF orientation applied). */
async function makeDerivative(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, MAX_DERIVATIVE_EDGE / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/webp', 0.86));
  if (!blob || blob.type !== 'image/webp') throw new Error('webp unsupported');
  return blob;
}
