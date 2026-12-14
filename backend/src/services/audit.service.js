import pool from '../config/db.js';
import { sanitizeAuditMetadata } from '../utils/sanitize.js';

export const AUDIT_ACTIONS = Object.freeze({
  AUTH_REGISTER: 'auth.register',
  AUTH_LOGIN_SUCCESS: 'auth.login.success',
  AUTH_LOGIN_FAILED: 'auth.login.failed',
  AUTH_LOGOUT: 'auth.logout',
  AUTH_PASSWORD_RESET_REQUESTED: 'auth.password_reset.requested',
  AUTH_PASSWORD_RESET_COMPLETED: 'auth.password_reset.completed',
  AUTH_PASSWORD_CHANGED: 'auth.password_changed',
  USER_CREATED: 'user.created',
  USER_UPDATED: 'user.updated',
  USER_ROLE_CHANGED: 'user.role_changed',
  USER_STATUS_CHANGED: 'user.status_changed',
  USER_PASSWORD_RESET: 'user.password_reset',
  USER_BOOTSTRAPPED: 'user.bootstrap_admin',
  EMPLOYEE_CREATED: 'employee.created',
  EMPLOYEE_UPDATED: 'employee.updated',
  EMPLOYEE_DELETED: 'employee.deleted',
  SETTINGS_UPDATED: 'settings.updated'
});

/**
 * Writes an audit entry. Pass a transaction connection as `executor` when the
 * audit record must commit atomically with the action it describes.
 */
export async function recordAudit(
  { actorUserId = null, action, resourceType = null, resourceId = null, metadata = null, req = null },
  executor = pool
) {
  const safeMetadata = sanitizeAuditMetadata(metadata);
  const ipAddress = req?.ip ? String(req.ip).slice(0, 45) : null;
  const userAgent = req?.get?.('user-agent') ? String(req.get('user-agent')).slice(0, 255) : null;

  await executor.execute(
    `INSERT INTO audit_logs
       (actor_user_id, action, resource_type, resource_id, ip_address, user_agent, metadata)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      actorUserId,
      action,
      resourceType,
      resourceId === null || resourceId === undefined ? null : String(resourceId).slice(0, 64),
      ipAddress,
      userAgent,
      safeMetadata ? JSON.stringify(safeMetadata) : null
    ]
  );
}

/**
 * Audit logging must never break authentication flows. Use this for events
 * outside of a transaction (for example failed logins) so a logging outage
 * cannot leak details or crash the request.
 */
export async function recordAuditSafe(entry) {
  try {
    await recordAudit(entry);
  } catch (error) {
    console.error('Unable to write audit log:', error.message);
  }
}
