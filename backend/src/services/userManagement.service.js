import { withTransaction } from '../config/db.js';
import { ApiError } from '../utils/errors.js';
import { AUDIT_ACTIONS, recordAudit } from './audit.service.js';
import {
  assertActiveAdminRemains,
  lockActiveAdministrators,
  USER_SELECT
} from './user.service.js';

/**
 * Applies an administrator-initiated account update as one transaction:
 *  - blocks self role/status changes (no privilege escalation or self lockout)
 *  - keeps at least one active administrator
 *  - prevents duplicate emails
 *  - audits every sensitive field that changed
 */
export async function updateManagedUser({ actorId, targetId, changes, req }) {
  if (
    Number(actorId) === Number(targetId) &&
    (changes.role !== undefined || changes.status !== undefined)
  ) {
    throw new ApiError(403, 'You cannot change your own role or account status.', {
      code: 'SELF_PRIVILEGE_CHANGE'
    });
  }

  return withTransaction(async connection => {
    const [rows] = await connection.execute(
      `SELECT ${USER_SELECT} FROM users WHERE id = ? FOR UPDATE`,
      [targetId]
    );
    const target = rows[0];
    if (!target) throw ApiError.notFound('User not found.');

    const nextRole = changes.role ?? target.role;
    const nextStatus = changes.status ?? target.status;
    const nextName = changes.name ?? target.name;
    const nextEmail =
      changes.email === undefined ? target.email : String(changes.email).trim().toLowerCase();

    if (nextRole !== target.role || nextStatus !== target.status) {
      // Lock every active administrator in a stable order before counting so
      // concurrent demotions cannot both pass the "last admin" check.
      const lockedAdmins = await lockActiveAdministrators(connection);
      assertActiveAdminRemains(lockedAdmins, target, nextRole, nextStatus);
    }

    if (nextEmail !== target.email) {
      const [duplicates] = await connection.execute(
        'SELECT id FROM users WHERE email = ? AND id <> ? LIMIT 1',
        [nextEmail, targetId]
      );
      if (duplicates.length) {
        throw new ApiError(409, 'An account with this email already exists.', { code: 'EMAIL_IN_USE' });
      }
    }

    const assignments = [];
    const params = [];

    if (nextName !== target.name) {
      assignments.push('name = ?');
      params.push(nextName);
    }
    if (nextEmail !== target.email) {
      assignments.push('email = ?');
      params.push(nextEmail);
    }
    if (nextRole !== target.role) {
      assignments.push('role = ?');
      params.push(nextRole);
    }
    if (nextStatus !== target.status) {
      assignments.push('status = ?');
      params.push(nextStatus);
      if (nextStatus === 'ACTIVE') {
        assignments.push('failed_login_attempts = 0', 'locked_until = NULL');
      }
    }

    if (assignments.length) {
      await connection.execute(
        `UPDATE users SET ${assignments.join(', ')} WHERE id = ?`,
        [...params, targetId]
      );
    }

    if (nextRole !== target.role) {
      await recordAudit(
        {
          actorUserId: actorId,
          action: AUDIT_ACTIONS.USER_ROLE_CHANGED,
          resourceType: 'user',
          resourceId: targetId,
          metadata: { from: target.role, to: nextRole },
          req
        },
        connection
      );
    }

    if (nextStatus !== target.status) {
      await recordAudit(
        {
          actorUserId: actorId,
          action: AUDIT_ACTIONS.USER_STATUS_CHANGED,
          resourceType: 'user',
          resourceId: targetId,
          metadata: { from: target.status, to: nextStatus },
          req
        },
        connection
      );
    }

    if (nextName !== target.name || nextEmail !== target.email) {
      await recordAudit(
        {
          actorUserId: actorId,
          action: AUDIT_ACTIONS.USER_UPDATED,
          resourceType: 'user',
          resourceId: targetId,
          metadata: {
            changedFields: [
              nextName !== target.name ? 'name' : null,
              nextEmail !== target.email ? 'email' : null
            ].filter(Boolean)
          },
          req
        },
        connection
      );
    }

    const [updated] = await connection.execute(`SELECT ${USER_SELECT} FROM users WHERE id = ?`, [
      targetId
    ]);
    return updated[0];
  });
}
