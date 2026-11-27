// Shared media policy used by BOTH the browser (early, friendly feedback) and the
// Netlify Functions (authoritative enforcement). Never rely on the browser copy alone.

export const KINDS = Object.freeze({
  IMAGE: 'image',
  PDF: 'pdf',
  VIDEO: 'video',
  OFFICE: 'office',
});

// Extension -> canonical MIME type and kind. The extension and the declared MIME must agree,
// and the first bytes of the stored object are sniffed server-side before a file is marked ready.
export const ALLOWED_TYPES = Object.freeze({
  jpg: { mime: 'image/jpeg', kind: KINDS.IMAGE, label: 'JPEG' },
  jpeg: { mime: 'image/jpeg', kind: KINDS.IMAGE, label: 'JPEG' },
  png: { mime: 'image/png', kind: KINDS.IMAGE, label: 'PNG' },
  webp: { mime: 'image/webp', kind: KINDS.IMAGE, label: 'WEBP' },
  pdf: { mime: 'application/pdf', kind: KINDS.PDF, label: 'PDF' },
  mp4: { mime: 'video/mp4', kind: KINDS.VIDEO, label: 'MP4' },
  mov: { mime: 'video/quicktime', kind: KINDS.VIDEO, label: 'MOV' },
  webm: { mime: 'video/webm', kind: KINDS.VIDEO, label: 'WEBM' },
  doc: { mime: 'application/msword', kind: KINDS.OFFICE, label: 'Word (DOC)' },
  docx: {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    kind: KINDS.OFFICE,
    label: 'Word (DOCX)',
  },
  ppt: { mime: 'application/vnd.ms-powerpoint', kind: KINDS.OFFICE, label: 'PowerPoint (PPT)' },
  pptx: {
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    kind: KINDS.OFFICE,
    label: 'PowerPoint (PPTX)',
  },
});

// Browsers report a handful of aliases; normalise them to the canonical type.
const MIME_ALIASES = {
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
  'video/x-m4v': 'video/mp4',
  'application/x-pdf': 'application/pdf',
};

export const ALLOWED_MIME_TYPES = Object.freeze([
  ...new Set(Object.values(ALLOWED_TYPES).map((t) => t.mime)),
]);

export const ACCEPT_ATTRIBUTE = Object.keys(ALLOWED_TYPES)
  .map((ext) => `.${ext}`)
  .concat(ALLOWED_MIME_TYPES)
  .join(',');

export const DEFAULT_LIMITS = Object.freeze({
  uploadMb: 50,
  maxVideoSeconds: 180,
  maxFilesPerBatch: 40,
  minDurationSeconds: 3,
  maxDurationSeconds: 120,
  defaultDurationSeconds: 8,
});

export function extensionOf(name = '') {
  const match = /\.([a-z0-9]+)$/i.exec(String(name).trim());
  return match ? match[1].toLowerCase() : '';
}

export function normaliseMime(mime = '') {
  const m = String(mime).toLowerCase().split(';')[0].trim();
  return MIME_ALIASES[m] || m;
}

/**
 * Validate a file description. Returns { ok, kind, mime, ext } or { ok:false, reason }.
 * `reason` is always safe to show to staff.
 */
export function classifyFile({ name, mime, size }, { uploadMb = DEFAULT_LIMITS.uploadMb } = {}) {
  const ext = extensionOf(name);
  const type = ALLOWED_TYPES[ext];
  if (!type) {
    return {
      ok: false,
      reason: `“.${ext || '?'}” files are not supported. Use JPEG, PNG, WEBP, PDF, MP4, MOV, WEBM, DOC, DOCX, PPT or PPTX.`,
    };
  }
  const declared = normaliseMime(mime);
  // Some operating systems send an empty or generic type for Office/MOV files — fall back to the extension.
  const generic = !declared || declared === 'application/octet-stream' || declared === 'application/zip';
  if (!generic && declared !== type.mime) {
    return { ok: false, reason: `This file says it is “${declared}” but is named .${ext}. Please re-export it.` };
  }
  const bytes = Number(size);
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return { ok: false, reason: 'This file is empty.' };
  }
  const limit = uploadMb * 1024 * 1024;
  if (bytes > limit) {
    return { ok: false, reason: `This file is ${formatBytes(bytes)}. The limit is ${uploadMb} MB.` };
  }
  return { ok: true, kind: type.kind, mime: type.mime, ext, label: type.label };
}

/**
 * Identify a file family from its first bytes (magic numbers).
 * Returns one of: jpeg, png, webp, pdf, isobmff (mp4/mov), webm, ole (doc/ppt), zip (docx/pptx), or null.
 */
export function sniffBytes(input) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input || []);
  const ascii = (start, len) => String.fromCharCode(...b.subarray(start, start + len));
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length >= 8 && b[0] === 0x89 && ascii(1, 3) === 'PNG') return 'png';
  if (b.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'webp';
  if (b.length >= 5 && ascii(0, 5) === '%PDF-') return 'pdf';
  if (b.length >= 8 && ['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip'].includes(ascii(4, 4))) return 'isobmff';
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'webm';
  if (b.length >= 8 && [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every((v, i) => b[i] === v)) return 'ole';
  if (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) return 'zip';
  return null;
}

const EXPECTED_SIGNATURE = {
  'image/jpeg': ['jpeg'],
  'image/png': ['png'],
  'image/webp': ['webp'],
  'application/pdf': ['pdf'],
  'video/mp4': ['isobmff'],
  'video/quicktime': ['isobmff'],
  'video/webm': ['webm'],
  'application/msword': ['ole'],
  'application/vnd.ms-powerpoint': ['ole'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['zip'],
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['zip'],
};

export function signatureMatches(mime, bytes) {
  const family = sniffBytes(bytes);
  return Boolean(family && (EXPECTED_SIGNATURE[normaliseMime(mime)] || []).includes(family));
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

export function clampDuration(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return DEFAULT_LIMITS.defaultDurationSeconds;
  return Math.min(DEFAULT_LIMITS.maxDurationSeconds, Math.max(DEFAULT_LIMITS.minDurationSeconds, n));
}
