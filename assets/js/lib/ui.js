// Small DOM helpers: escaping, toasts, confirmations, busy buttons.
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Tagged template that escapes interpolations unless wrapped with raw(). */
export function html(strings, ...values) {
  return strings.reduce((out, str, i) => {
    if (i >= values.length) return out + str;
    const v = values[i];
    const rendered = Array.isArray(v) ? v.map((x) => (x && x.__raw !== undefined ? x.__raw : esc(x))).join('') : v && v.__raw !== undefined ? v.__raw : esc(v);
    return out + str + rendered;
  }, '');
}
export const raw = (s) => ({ __raw: String(s ?? '') });

let region;
export function toast(message, { type = 'success', timeout = 4200 } = {}) {
  if (!region) {
    region = document.createElement('div');
    region.className = 'toast-region';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    document.body.append(region);
  }
  const el = document.createElement('div');
  el.className = `toast${type === 'error' ? ' is-error' : ''}`;
  el.innerHTML = `<span class="toast-dot"></span><div>${esc(message)}</div>`;
  region.append(el);
  setTimeout(() => {
    el.classList.add('is-leaving');
    el.addEventListener('animationend', () => el.remove(), { once: true });
  }, timeout);
}

/**
 * Promise-based confirmation dialog.
 * @returns {Promise<string|boolean>} false if cancelled; true or the typed value when confirmed.
 */
export function confirmDialog({ title, message, confirmLabel = 'Confirm', danger = false, requireText = null, inputLabel = '' }) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'dialog';
    dlg.innerHTML = `
      <form method="dialog">
        <div class="dialog-body">
          <h2>${esc(title)}</h2>
          <p>${esc(message)}</p>
          ${requireText !== null ? `<label class="field" style="margin-top:1rem"><span>${esc(inputLabel)}</span><input class="input" name="confirm" autocomplete="off" required></label>` : ''}
        </div>
        <div class="dialog-actions">
          <button class="btn btn-ghost" value="cancel" type="submit" formnovalidate>Cancel</button>
          <button class="btn ${danger ? 'btn-danger-solid' : 'btn-primary'}" value="ok" type="submit">${esc(confirmLabel)}</button>
        </div>
      </form>`;
    document.body.append(dlg);
    const input = dlg.querySelector('input');
    dlg.addEventListener('close', () => {
      const ok = dlg.returnValue === 'ok';
      const value = input ? input.value.trim() : true;
      dlg.remove();
      resolve(ok ? value : false);
    });
    dlg.showModal();
    (input || dlg.querySelector('.btn-ghost')).focus();
  });
}

export async function withBusy(button, fn) {
  if (!button) return fn();
  const label = button.innerHTML;
  button.setAttribute('aria-busy', 'true');
  button.disabled = true;
  button.innerHTML = `<span class="spinner" aria-hidden="true"></span><span>${esc(button.dataset.busy || 'Working…')}</span>`;
  try {
    return await fn();
  } finally {
    button.disabled = false;
    button.removeAttribute('aria-busy');
    button.innerHTML = label;
  }
}

export function relativeTime(iso) {
  if (!iso) return '—';
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  const abs = Math.abs(diff);
  if (abs < 60) return 'just now';
  if (abs < 3600) return rtf.format(-Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(-Math.round(diff / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(-Math.round(diff / 86400), 'day');
  return new Intl.DateTimeFormat('en-NG', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));
}

export function formatLagos(iso, opts = { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('en-NG', { timeZone: 'Africa/Lagos', ...opts }).format(new Date(iso));
}
