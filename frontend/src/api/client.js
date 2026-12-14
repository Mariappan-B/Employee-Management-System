import axios from 'axios';

const CSRF_COOKIE_NAME = import.meta.env.VITE_CSRF_COOKIE_NAME || 'ems_csrf';
const CSRF_HEADER_NAME = 'X-CSRF-Token';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5000/api',
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' }
});

let csrfToken = null;

function readCookie(name) {
  const match = document.cookie
    .split('; ')
    .find(entry => entry.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : null;
}

/**
 * Fetches the double-submit CSRF token once and reuses it. The token also
 * lives in a non-HttpOnly cookie; the header echo is what the API checks.
 */
export async function ensureCsrfToken(force = false) {
  if (!force && csrfToken) return csrfToken;
  const { data } = await api.get('/auth/csrf');
  csrfToken = data?.data?.csrfToken || null;
  return csrfToken;
}

api.interceptors.request.use(async config => {
  const method = (config.method || 'get').toLowerCase();
  if (['post', 'put', 'patch', 'delete'].includes(method)) {
    if (!csrfToken) {
      try {
        await ensureCsrfToken();
      } catch {
        // The request will fail with a clear CSRF error from the API.
      }
    }
    const token = csrfToken || readCookie(CSRF_COOKIE_NAME);
    if (token) config.headers[CSRF_HEADER_NAME] = token;
  }
  return config;
});

api.interceptors.response.use(
  response => response,
  async error => {
    const { response, config } = error;

    if (
      response?.status === 403 &&
      response?.data?.code === 'CSRF_INVALID' &&
      config &&
      !config._csrfRetried
    ) {
      config._csrfRetried = true;
      try {
        await ensureCsrfToken(true);
        if (csrfToken) config.headers[CSRF_HEADER_NAME] = csrfToken;
        return api(config);
      } catch {
        // Fall through to the original error.
      }
    }

    const sessionRejected =
      response?.status === 401 ||
      (response?.status === 403 && String(response?.data?.code || '').startsWith('ACCOUNT_'));

    if (sessionRejected && !config?.skipAuthEvent) {
      // AuthContext listens for this and clears the local session so route
      // guards send the user back to the login page.
      window.dispatchEvent(new Event('auth:unauthorized'));
    }

    return Promise.reject(error);
  }
);

export function unwrap(response) {
  return response?.data?.data ?? {};
}

export function getErrorMessage(error, fallback = 'Something went wrong. Please try again.') {
  const data = error?.response?.data;
  if (Array.isArray(data?.errors) && data.errors.length) return data.errors[0].message;
  return data?.message || fallback;
}

export default api;
