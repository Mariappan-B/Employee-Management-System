import { env } from '../config/env.js';
import { ApiError } from '../utils/errors.js';
import { randomToken, safeEqualStrings } from '../utils/tokens.js';
import { setCsrfCookie } from '../utils/cookies.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Issues (or re-uses) the non-HttpOnly CSRF cookie. The SPA echoes the value in
 * the X-CSRF-Token header for every state-changing request. Comparing the two
 * proves the request originated from our own frontend, not a third-party page.
 */
export function issueCsrfToken(req, res) {
  const existing = req.cookies?.[env.csrf.cookieName];
  const token = typeof existing === 'string' && existing.length >= 32 ? existing : randomToken();
  setCsrfCookie(res, token);
  return token;
}

export function csrfProtection(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();

  const origin = req.get('origin');
  if (origin && !env.clientOrigins.includes(origin)) {
    return next(
      new ApiError(403, 'This request origin is not allowed.', { code: 'CSRF_ORIGIN_REJECTED' })
    );
  }

  const cookieToken = req.cookies?.[env.csrf.cookieName];
  const headerToken = req.get(env.csrf.headerName);

  if (!safeEqualStrings(cookieToken, headerToken)) {
    return next(
      new ApiError(403, 'Your security token is missing or expired. Refresh the page and try again.', {
        code: 'CSRF_INVALID'
      })
    );
  }

  return next();
}
