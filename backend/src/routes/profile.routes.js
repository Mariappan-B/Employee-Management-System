import { Router } from 'express';
import { body } from 'express-validator';
import pool, { withTransaction } from '../config/db.js';
import { authenticate, ROLES, toPublicUser } from '../middleware/authenticate.js';
import { handleValidation } from '../middleware/validate.js';
import { AUDIT_ACTIONS, recordAudit } from '../services/audit.service.js';
import { employeeReadScope, EMPLOYEE_FIELDS, EMPLOYEE_JOIN } from '../services/employee.service.js';
import { getEmployeeVisibility } from '../services/settings.service.js';
import { hashPassword, verifyPassword } from '../utils/password.js';
import { ApiError } from '../utils/errors.js';
import { setAuthCookie } from '../utils/cookies.js';
import { sendSuccess } from '../utils/response.js';
import { signAccessToken } from '../utils/tokens.js';
import { nameRule, strongPasswordRule } from '../validators/common.js';

const router = Router();
router.use(authenticate);

router.get('/', async (req, res, next) => {
  try {
    const [employees] = await pool.execute(
      `SELECT ${EMPLOYEE_FIELDS} ${EMPLOYEE_JOIN} WHERE e.user_id = ? LIMIT 1`,
      [req.user.id]
    );
    const visibility = await getEmployeeVisibility();
    const scope = await employeeReadScope(req.user);

    return sendSuccess(res, {
      user: toPublicUser(req.user),
      employee: employees[0] || null,
      permissions: {
        role: req.user.role,
        canManageEmployees: req.user.role === ROLES.ADMIN,
        canManageUsers: req.user.role === ROLES.ADMIN,
        employeeVisibility: visibility,
        canReadAllEmployees: !scope.restricted,
        editableProfileFields: ['name']
      }
    });
  } catch (error) {
    return next(error);
  }
});

router.patch('/', [nameRule()], handleValidation, async (req, res, next) => {
  try {
    const name = String(req.body.name).trim();
    const updated = await withTransaction(async connection => {
      await connection.execute('UPDATE users SET name = ? WHERE id = ?', [name, req.user.id]);
      await recordAudit(
        {
          actorUserId: req.user.id,
          action: AUDIT_ACTIONS.USER_UPDATED,
          resourceType: 'user',
          resourceId: req.user.id,
          metadata: { changedFields: ['name'], self: true },
          req
        },
        connection
      );
      const [rows] = await connection.execute(
        'SELECT id, name, email, role, status, last_login_at, created_at, updated_at FROM users WHERE id = ?',
        [req.user.id]
      );
      return rows[0];
    });

    return sendSuccess(res, { user: toPublicUser(updated) }, { message: 'Profile updated successfully.' });
  } catch (error) {
    return next(error);
  }
});

router.post(
  '/password',
  [
    body('currentPassword').isString().withMessage('Current password is required.').isLength({ min: 1, max: 200 }),
    strongPasswordRule('newPassword')
  ],
  handleValidation,
  async (req, res, next) => {
    try {
      const [rows] = await pool.execute(
        'SELECT id, password_hash, token_version FROM users WHERE id = ?',
        [req.user.id]
      );
      const account = rows[0];
      if (!account) throw ApiError.unauthorized();

      const matches = await verifyPassword(req.body.currentPassword, account.password_hash);
      if (!matches) {
        throw new ApiError(400, 'Your current password is incorrect.', {
          code: 'INVALID_CURRENT_PASSWORD'
        });
      }

      if (req.body.currentPassword === req.body.newPassword) {
        throw ApiError.badRequest('Choose a password that is different from your current password.');
      }

      const passwordHash = await hashPassword(req.body.newPassword);

      const updated = await withTransaction(async connection => {
        await connection.execute(
          `UPDATE users
           SET password_hash = ?, password_changed_at = NOW(), token_version = token_version + 1,
               password_reset_token_hash = NULL, password_reset_expires_at = NULL,
               failed_login_attempts = 0, locked_until = NULL
           WHERE id = ?`,
          [passwordHash, req.user.id]
        );
        await recordAudit(
          {
            actorUserId: req.user.id,
            action: AUDIT_ACTIONS.AUTH_PASSWORD_CHANGED,
            resourceType: 'user',
            resourceId: req.user.id,
            metadata: { self: true },
            req
          },
          connection
        );
        const [fresh] = await connection.execute(
          `SELECT id, name, email, role, status, token_version, last_login_at, created_at, updated_at
           FROM users WHERE id = ?`,
          [req.user.id]
        );
        return fresh[0];
      });

      // Bumping token_version invalidates every other session. The current
      // browser receives a freshly signed token so it stays signed in.
      setAuthCookie(res, signAccessToken(updated));

      return sendSuccess(res, { user: toPublicUser(updated) }, { message: 'Password changed successfully.' });
    } catch (error) {
      return next(error);
    }
  }
);

export default router;
