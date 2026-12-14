import pool from '../config/db.js';
import { env } from '../config/env.js';
import { ApiError } from '../utils/errors.js';
import { verifyAccessToken } from '../utils/tokens.js';

export const ROLES = Object.freeze({ ADMIN: 'ADMIN', USER: 'USER' });
export const ACCOUNT_STATUSES = Object.freeze(['ACTIVE', 'INACTIVE', 'LOCKED']);

const USER_COLUMNS = `id, name, email, role, status, failed_login_attempts, locked_until,
  last_login_at, token_version, created_at, updated_at`;

export function toPublicUser(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    name: row.name,
    email: row.email,
    role: row.role,
    status: row.status,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export function toAdminUser(row) {
  const user = toPublicUser(row);
  if (!user) return null;
  return {
    ...user,
    failedLoginAttempts: Number(row.failed_login_attempts || 0),
    lockedUntil: row.locked_until || null
  };
}

async function resolveUserFromRequest(req) {
  const token = req.cookies?.[env.cookie.name];
  if (!token) throw ApiError.unauthorized();

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    throw new ApiError(401, 'Your session is invalid or has expired. Please sign in again.', {
      code: 'SESSION_EXPIRED'
    });
  }

  const [rows] = await pool.execute(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`, [payload.sub]);
  const user = rows[0];

  if (!user || String(user.id) !== String(payload.sub)) {
    throw new ApiError(401, 'Your session is invalid or has expired. Please sign in again.', {
      code: 'SESSION_EXPIRED'
    });
  }

  if (Number(payload.tv || 0) !== Number(user.token_version || 0)) {
    throw new ApiError(401, 'Your session has expired. Please sign in again.', {
      code: 'SESSION_EXPIRED'
    });
  }

  // Account status is re-checked on every protected request so deactivation
  // and locking take effect immediately, not when the JWT expires.
  if (user.status !== 'ACTIVE') {
    const message =
      user.status === 'LOCKED'
        ? 'Your account is locked. Please contact an administrator.'
        : 'Your account is inactive. Please contact an administrator.';
    throw new ApiError(403, message, { code: `ACCOUNT_${user.status}` });
  }

  if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
    throw new ApiError(403, 'Your account is temporarily locked. Please try again later.', {
      code: 'ACCOUNT_TEMPORARILY_LOCKED'
    });
  }

  return user;
}

export async function authenticate(req, res, next) {
  try {
    req.user = await resolveUserFromRequest(req);
    req.userId = req.user.id;
    next();
  } catch (error) {
    next(error);
  }
}

/**
 * Best-effort authentication for endpoints such as logout that should work
 * even when the session is already expired.
 */
export async function optionalAuthenticate(req, res, next) {
  try {
    req.user = await resolveUserFromRequest(req);
    req.userId = req.user.id;
  } catch {
    req.user = null;
    req.userId = null;
  }
  next();
}

export function authorize(...allowedRoles) {
  const allowed = new Set(allowedRoles);
  return function authorizationMiddleware(req, res, next) {
    if (!req.user) return next(ApiError.unauthorized());
    if (!allowed.has(req.user.role)) {
      return next(
        new ApiError(403, 'You do not have permission to perform this action.', {
          code: 'FORBIDDEN',
          details: [{ requiredRoles: [...allowed] }]
        })
      );
    }
    return next();
  };
}

export const requireAdmin = authorize(ROLES.ADMIN);
