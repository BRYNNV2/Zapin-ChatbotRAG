const rawBaseUrl = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').trim();

export const API_BASE_URL = rawBaseUrl.replace(/\/+$/, '');

export const AUTH_EXPIRED_EVENT = 'zapin:auth-expired';

export function apiUrl(path) {
  const cleanPath = String(path || '').startsWith('/') ? String(path || '') : `/${String(path || '')}`;
  return `${API_BASE_URL}${cleanPath}`;
}

export function notifyAuthExpired(reason = '') {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(AUTH_EXPIRED_EVENT, {
      detail: { reason }
    })
  );
}

function hasAuthorizationHeader(headers) {
  if (!headers) return false;
  if (typeof Headers !== 'undefined' && headers instanceof Headers) {
    return Boolean(headers.get('Authorization') || headers.get('authorization'));
  }
  if (typeof headers === 'object') {
    return Boolean(headers.Authorization || headers.authorization);
  }
  return false;
}

export async function apiFetch(path, options = {}) {
  const res = await fetch(apiUrl(path), options);
  if (res.status === 401 && hasAuthorizationHeader(options.headers)) {
    let reason = '';
    try {
      const cloned = res.clone();
      const data = await cloned.json();
      if (data && typeof data.detail === 'string') {
        reason = data.detail;
      }
    } catch {}
    notifyAuthExpired(reason);
  }
  return res;
}
