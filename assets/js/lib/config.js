// Loads PUBLIC runtime configuration from /api/config (Supabase URL + publishable key only).
let pending = null;

export function loadConfig() {
  if (!pending) {
    pending = fetch('/api/config', { headers: { accept: 'application/json' } })
      .then((res) => {
        if (!res.ok) throw new Error('config');
        return res.json();
      })
      .catch(() => ({ configured: false }));
  }
  return pending;
}
