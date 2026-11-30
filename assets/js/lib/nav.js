// Page navigation helper. In the self-contained demo preview the host page provides
// window.__nbteNavigate so links switch tabs instead of loading real URLs.
export function navigate(path, { replace = true } = {}) {
  const hook = globalThis.__nbteNavigate;
  if (typeof hook === 'function') return hook(path);
  if (replace) location.replace(path);
  else location.assign(path);
}
