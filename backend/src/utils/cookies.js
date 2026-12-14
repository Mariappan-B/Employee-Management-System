import { env } from '../config/env.js';

function baseCookieOptions({ httpOnly }) {
  const options = {
    httpOnly,
    secure: env.cookie.secure,
    sameSite: env.cookie.sameSite,
    path: '/'
  };
  if (env.cookie.domain) options.domain = env.cookie.domain;
  return options;
}

export function setAuthCookie(res, token) {
  res.cookie(env.cookie.name, token, {
    ...baseCookieOptions({ httpOnly: true }),
    maxAge: env.cookie.maxAgeMs
  });
}

export function clearAuthCookie(res) {
  res.clearCookie(env.cookie.name, baseCookieOptions({ httpOnly: true }));
}

export function setCsrfCookie(res, token) {
  // The double-submit CSRF cookie is intentionally readable by the SPA so it
  // can echo the value in a request header. It contains no session data.
  res.cookie(env.csrf.cookieName, token, {
    ...baseCookieOptions({ httpOnly: false }),
    maxAge: env.cookie.maxAgeMs
  });
}

export function clearCsrfCookie(res) {
  res.clearCookie(env.csrf.cookieName, baseCookieOptions({ httpOnly: false }));
}
