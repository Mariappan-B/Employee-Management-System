import pool from '../config/db.js';
import { ApiError } from '../utils/errors.js';

export const USER_SELECT = `id, name, email, role, status, failed_login_attempts, locked_until,
  last_login_at, token_version, created_at, updated_at`;

export async function findUserByEmail(email, executor = pool) {
  const [rows] = await executor.execute(
    `SELECT ${USER_SELECT}, password_hash FROM users WHERE email = ? LIMIT 1`,
    [String(email).trim().toLowerCase()]
  );
  return rows[0] || null;
}

export async function findUserById(id, executor = pool, { forUpdate = false } = {}) {
  const [rows] = await executor.execute(
    `SELECT ${USER_SELECT} FROM users WHERE id = ? LIMIT 1${forUpdate ? ' FOR UPDATE' : ''}`,
    [id]
  );
  return rows[0] || null;
}

export async function emailInUse(email, { excludeUserId = null, executor = pool } = {}) {
  const params = [String(email).trim().toLowerCase()];
  let sql = 'SELECT id FROM users WHERE email = ?';
  if (excludeUserId) {
    sql += ' AND id <> ?';
    params.push(excludeUserId);
  }
  const [rows] = await executor.execute(`${sql} LIMIT 1`, params);
  return rows.length > 0;
}

/**
 * Locks every active administrator row in a deterministic order. Taking these
 * locks up front prevents two concurrent requests from each believing another
 * active administrator remains.
 */
export async function lockActiveAdministrators(connection) {
  const [rows] = await connection.execute(
    `SELECT id FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE' ORDER BY id FOR UPDATE`
  );
  return rows;
}

/**
 * Throws unless the requested change leaves at least one active administrator.
 */
export function assertActiveAdminRemains(lockedAdmins, target, nextRole, nextStatus) {
  const wasActiveAdmin = target.role === 'ADMIN' && target.status === 'ACTIVE';
  const staysActiveAdmin = nextRole === 'ADMIN' && nextStatus === 'ACTIVE';

  if (!wasActiveAdmin || staysActiveAdmin) return;

  const otherAdmins = lockedAdmins.filter(row => Number(row.id) !== Number(target.id));
  if (otherAdmins.length === 0) {
    throw new ApiError(409, 'At least one active administrator must remain. Promote another user first.', {
      code: 'LAST_ACTIVE_ADMIN'
    });
  }
}

const ALLOWED_ROLE_VALUES = new Set(['ADMIN', 'USER']);
const ALLOWED_STATUS_VALUES = new Set(['ACTIVE', 'INACTIVE', 'LOCKED']);

export function assertValidRole(role) {
  if (!ALLOWED_ROLE_VALUES.has(role)) {
    throw ApiError.badRequest('Role must be either ADMIN or USER.');
  }
}

export function assertValidStatus(status) {
  if (!ALLOWED_STATUS_VALUES.has(status)) {
    throw ApiError.badRequest('Status must be ACTIVE, INACTIVE or LOCKED.');
  }
}
