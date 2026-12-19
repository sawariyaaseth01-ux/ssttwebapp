let csrfToken = '';

const isVercelHost = typeof window !== 'undefined' && window.location.hostname.endsWith('.vercel.app');
export const API_BASE = isVercelHost ? '' : (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

export function apiUrl(path) {
  if (!path) return API_BASE;
  if (/^https?:\/\//i.test(path)) return path;
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`;
}

export function setCsrfToken(token) {
  csrfToken = token || '';
}

export function getCsrfToken() {
  return csrfToken;
}

export class ApiError extends Error {
  constructor(message, status, payload = null) {
    super(message);
    this.status = status;
    this.payload = payload;
  }
}

export async function apiRequest(path, options = {}) {
  const { method = 'GET', body, headers = {}, isFormData = false, timeoutMs = 25000, _retried = false } = options;
  const reqHeaders = { ...headers };

  if (method !== 'GET' && !csrfToken && !path.startsWith('/api/auth/session')) {
    try {
      await apiRequest('/api/auth/session', { headers: { 'X-Desk-Poll': '1' } });
    } catch {
      // Proceed and let the primary request surface any connectivity error
    }
  }

  if (method !== 'GET' && csrfToken) {
    reqHeaders['X-CSRF-Token'] = csrfToken;
  }
  if (!isFormData && body !== undefined && !reqHeaders['Content-Type']) {
    reqHeaders['Content-Type'] = 'application/json';
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res;
  try {
    res = await fetch(apiUrl(path), {
      method,
      credentials: 'include',
      headers: reqHeaders,
      signal: controller.signal,
      body: isFormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new ApiError('Request timed out. Please check that the backend server is running.', 504);
    }
    throw new ApiError('Unable to reach the trading desk server.', 503);
  } finally {
    clearTimeout(timer);
  }

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (data && data.csrfToken) {
    csrfToken = data.csrfToken;
  }

  if (!res.ok) {
    const message = (data && (data.error || data.message)) || `Request failed (${res.status})`;
    if (
      res.status === 403 &&
      method !== 'GET' &&
      !_retried &&
      !path.startsWith('/api/auth/session') &&
      message.toLowerCase().includes('security token')
    ) {
      const sessionData = await apiRequest('/api/auth/session', { headers: { 'X-Desk-Poll': '1' } });
      if (sessionData && sessionData.csrfToken && (sessionData.authenticated || path === '/api/auth/login')) {
        return apiRequest(path, { ...options, _retried: true });
      }
    }
    throw new ApiError(message, res.status, data);
  }

  return data;
}
