import { Router } from 'express';
import { body, query } from 'express-validator';
import pool, { withTransaction } from '../config/db.js';
import { authenticate, requireAdmin, toAdminUser } from '../middleware/authenticate.js';
import { handleValidation } from '../middleware/validate.js';
import { AUDIT_ACTIONS, recordAudit } from '../services/audit.service.js';
import { updateManagedUser } from '../services/userManagement.service.js';
import {
  assertValidRole,
  assertValidStatus,
  emailInUse,
  findUserById,
  USER_SELECT
} from '../services/user.service.js';
import { hashPassword } from '../utils/password.js';
import { ApiError } from '../utils/errors.js';
import { likePattern } from '../utils/sql.js';
import { resolvePagination, resolveSort, paginationMeta } from '../utils/pagination.js';
import { sendSuccess } from '../utils/response.js';
import {
  emailRule,
  idParamRule,
  nameRule,
  paginationRules,
  strongPasswordRule
} from '../validators/common.js';

const router = Router();
router.use(authenticate, requireAdmin);

const USER_SORT_COLUMNS = Object.freeze({
  created_at: 'u.created_at',
  name: 'u.name',
  email: 'u.email',
  role: 'u.role',
  status: 'u.status',
  last_login_at: 'u.last_login_at'
});

const listRules = [
  ...paginationRules,
  query('search').optional().isString().trim().isLength({ max: 100 }).withMessage('Search is too long.'),
  query('role').optional().isIn(['ADMIN', 'USER']).withMessage('Role filter must be ADMIN or USER.'),
  query('status')
    .optional()
    .isIn(['ACTIVE', 'INACTIVE', 'LOCKED'])
    .withMessage('Status filter must be ACTIVE, INACTIVE or LOCKED.'),
  query('sort')
    .optional()
    .isIn(Object.keys(USER_SORT_COLUMNS))
    .withMessage('Unsupported sort field.'),
  query('order').optional().isIn(['asc', 'desc']).withMessage('Order must be asc or desc.')
];

router.get('/', listRules, handleValidation, async (req, res, next) => {
  try {
    const { page, limit, offset } = resolvePagination(req.query, { defaultLimit: 10 });
    const { column, order } = resolveSort(req.query, USER_SORT_COLUMNS, 'created_at');

    const where = [];
    const params = [];

    const search = String(req.query.search || '').trim();
    if (search) {
      where.push('(u.name LIKE ? OR u.email LIKE ?)');
      const term = likePattern(search);
      params.push(term, term);
    }
    if (req.query.role) {
      where.push('u.role = ?');
      params.push(req.query.role);
    }
    if (req.query.status) {
      where.push('u.status = ?');
      params.push(req.query.status);
    }

    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const [countRows] = await pool.execute(`SELECT COUNT(*) AS total FROM users u ${clause}`, params);
    const [rows] = await pool.execute(
      `SELECT ${USER_SELECT} FROM users u ${clause}
       ORDER BY ${column} ${order}, u.id ${order}
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    return sendSuccess(res, {
      users: rows.map(toAdminUser),
      pagination: paginationMeta({ page, limit, total: Number(countRows[0].total) })
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/:id', [idParamRule('id')], handleValidation, async (req, res, next) => {
  try {
    const user = await findUserById(req.params.id);
    if (!user) throw ApiError.notFound('User not found.');
    return sendSuccess(res, { user: toAdminUser(user) });
  } catch (error) {
    return next(error);
  }
});

router.post(
  '/',
  [
    nameRule(),
    emailRule,
    strongPasswordRule('password'),
    body('role').optional().isIn(['ADMIN', 'USER']).withMessage('Role must be ADMIN or USER.'),
    body('status')
      .optional()
      .isIn(['ACTIVE', 'INACTIVE', 'LOCKED'])
      .withMessage('Status must be ACTIVE, INACTIVE or LOCKED.')
  ],
  handleValidation,
  async (req, res, next) => {
    try {
      const name = String(req.body.name).trim();
      const email = String(req.body.email).trim().toLowerCase();
      const role = req.body.role || 'USER';
      const status = req.body.status || 'ACTIVE';

      assertValidRole(role);
      assertValidStatus(status);

      if (await emailInUse(email)) {
        throw new ApiError(409, 'An account with this email already exists.', { code: 'EMAIL_IN_USE' });
      }

      const passwordHash = await hashPassword(req.body.password);

      const user = await withTransaction(async connection => {
        const [result] = await connection.execute(
          `INSERT INTO users (name, email, password_hash, role, status)
           VALUES (?, ?, ?, ?, ?)`,
          [name, email, passwordHash, role, status]
        );

        await recordAudit(
          {
            actorUserId: req.user.id,
            action: AUDIT_ACTIONS.USER_CREATED,
            resourceType: 'user',
            resourceId: result.insertId,
            metadata: { role, status },
            req
          },
          connection
        );

        const [rows] = await connection.execute(`SELECT ${USER_SELECT} FROM users WHERE id = ?`, [
          result.insertId
        ]);
        return rows[0];
      });

      return sendSuccess(res, { user: toAdminUser(user) }, { status: 201, message: 'User created successfully.' });
    } catch (error) {
      if (error?.code === 'ER_DUP_ENTRY') {
        return next(new ApiError(409, 'An account with this email already exists.', { code: 'EMAIL_IN_USE' }));
      }
      return next(error);
    }
  }
);

router.patch(
  '/:id',
  [
    idParamRule('id'),
    body('name').optional().isString().trim().isLength({ min: 2, max: 100 }).withMessage('Name must be 2–100 characters.'),
    body('email').optional().isString().trim().isLength({ min: 3, max: 190 }).matches(/^[^\s@]+@[^\s@]+\.[^\s@]+$/).withMessage('Enter a valid email address.'),
    body('role').optional().isIn(['ADMIN', 'USER']).withMessage('Role must be ADMIN or USER.'),
    body('status')
      .optional()
      .isIn(['ACTIVE', 'INACTIVE', 'LOCKED'])
      .withMessage('Status must be ACTIVE, INACTIVE or LOCKED.')
  ],
  handleValidation,
  async (req, res, next) => {
    try {
      const provided = ['name', 'email', 'role', 'status'].some(
        field => req.body[field] !== undefined
      );
      if (!provided) {
        throw ApiError.badRequest('Provide at least one of: name, email, role, status.');
      }

      const updated = await updateManagedUser({
        actorId: req.user.id,
        targetId: req.params.id,
        changes: {
          name: req.body.name,
          email: req.body.email,
          role: req.body.role,
          status: req.body.status
        },
        req
      });
      return sendSuccess(res, { user: toAdminUser(updated) }, { message: 'User updated successfully.' });
    } catch (error) {
      return next(error);
    }
  }
);

router.patch(
  '/:id/role',
  [
    idParamRule('id'),
    body('role').isIn(['ADMIN', 'USER']).withMessage('Role must be ADMIN or USER.')
  ],
  handleValidation,
  async (req, res, next) => {
    try {
      const updated = await updateManagedUser({
        actorId: req.user.id,
        targetId: req.params.id,
        changes: { role: req.body.role },
        req
      });
      return sendSuccess(res, { user: toAdminUser(updated) }, { message: 'Role updated successfully.' });
    } catch (error) {
      return next(error);
    }
  }
);

router.patch(
  '/:id/status',
  [
    idParamRule('id'),
    body('status')
      .isIn(['ACTIVE', 'INACTIVE', 'LOCKED'])
      .withMessage('Status must be ACTIVE, INACTIVE or LOCKED.')
  ],
  handleValidation,
  async (req, res, next) => {
    try {
      const updated = await updateManagedUser({
        actorId: req.user.id,
        targetId: req.params.id,
        changes: { status: req.body.status },
        req
      });
      return sendSuccess(res, { user: toAdminUser(updated) }, { message: 'Account status updated successfully.' });
    } catch (error) {
      return next(error);
    }
  }
);

router.post(
  '/:id/password-reset',
  [idParamRule('id'), strongPasswordRule('newPassword')],
  handleValidation,
  async (req, res, next) => {
    try {
      const passwordHash = await hashPassword(req.body.newPassword);

      const updated = await withTransaction(async connection => {
        const [rows] = await connection.execute(
          `SELECT ${USER_SELECT} FROM users WHERE id = ? FOR UPDATE`,
          [req.params.id]
        );
        const target = rows[0];
        if (!target) throw ApiError.notFound('User not found.');

        await connection.execute(
          `UPDATE users
           SET password_hash = ?, password_changed_at = NOW(), token_version = token_version + 1,
               password_reset_token_hash = NULL, password_reset_expires_at = NULL,
               failed_login_attempts = 0, locked_until = NULL
           WHERE id = ?`,
          [passwordHash, req.params.id]
        );

        await recordAudit(
          {
            actorUserId: req.user.id,
            action: AUDIT_ACTIONS.USER_PASSWORD_RESET,
            resourceType: 'user',
            resourceId: req.params.id,
            metadata: { method: 'admin_reset' },
            req
          },
          connection
        );

        const [fresh] = await connection.execute(`SELECT ${USER_SELECT} FROM users WHERE id = ?`, [
          req.params.id
        ]);
        return fresh[0];
      });

      return sendSuccess(res, { user: toAdminUser(updated) }, { message: 'Password reset successfully.' });
    } catch (error) {
      return next(error);
    }
  }
);

export default router;
