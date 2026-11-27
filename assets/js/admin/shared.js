// Helpers shared by admin views.
import { icon } from '../lib/icons.js';
import { api } from '../lib/api.js';
import { scheduleStatus, PENDING_FILE_STATES } from '../../../shared/schedule.js';

export const STATUS_LABEL = { live: 'Live', scheduled: 'Scheduled', expired: 'Expired', draft: 'Draft', unpublished: 'Unpublished' };

export function statusBadge(activity) {
  const s = scheduleStatus(activity);
  return `<span class="badge badge-${s}">${STATUS_LABEL[s]}</span>`;
}

export function processingBadge(files = []) {
  if (files.some((f) => PENDING_FILE_STATES.includes(f.processing_status))) return '<span class="badge badge-processing">Processing</span>';
  if (files.some((f) => f.processing_status === 'failed')) return '<span class="badge badge-failed">Needs attention</span>';
  return '';
}

export function kindIcon(kind) {
  return icon({ image: 'image', video: 'video', pdf: 'doc', office: 'slides' }[kind] || 'file');
}

export const ACTIVITY_COLUMNS =
  'id, title, description, event_date, location, duration_seconds, state, starts_at, expires_at, position, created_at, updated_at, published_at, activity_files(id, kind, processing_status, display_path, position, original_name)';

/** Signed preview URLs for staff (5 minutes). */
export async function previewUrls(fileIds) {
  if (!fileIds.length) return {};
  try {
    const { urls } = await api('/api/media-preview', { file_ids: fileIds });
    return urls || {};
  } catch {
    return {};
  }
}

export function coverFile(files = []) {
  return [...files].sort((a, b) => a.position - b.position).find((f) => f.kind === 'image' && f.processing_status === 'ready');
}

export function emptyState({ ico = 'layers', title, text, action = '' }) {
  return `<div class="empty"><div class="empty-art">${icon(ico)}</div><h3>${title}</h3><p>${text}</p>${action}</div>`;
}

export function skeletonRows(n = 4) {
  return Array.from({ length: n }, () => '<div class="skeleton sk-row"></div>').join('');
}
