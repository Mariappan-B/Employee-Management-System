import { Router } from 'express';
import { body, query } from 'express-validator';
import pool, { withTransaction } from '../config/db.js';
import { authenticate, requireAdmin } from '../middleware/authenticate.js';
import { handleValidation } from '../middleware/validate.js';
import { AUDIT_ACTIONS, recordAudit } from '../services/audit.service.js';
import {
  EMPLOYEE_FIELDS,
  EMPLOYEE_JOIN,
  employeeReadScope,
  findEmployeeForUser
} from '../services/employee.service.js';
import { ApiError } from '../utils/errors.js';
import { paginationMeta, resolvePagination, resolveSort } from '../utils/pagination.js';
import { sendSuccess } from '../utils/response.js';
import { likePattern } from '../utils/sql.js';
import {
  EMAIL_REGEX,
  employeeStatusRule,
  idParamRule,
  paginationRules
} from '../validators/common.js';

const router = Router();
router.use(authenticate);

const EMPLOYEE_SORT_COLUMNS = Object.freeze({
  created_at: 'e.created_at',
  first_name: 'e.first_name',
  last_name: 'e.last_name',
  email: 'e.email',
  job_title: 'e.job_title',
  department: 'd.name',
  hire_date: 'e.hire_date',
  salary: 'e.salary',
  status: 'e.status'
});

const listRules = [
  ...paginationRules,
  query('search').optional().isString().trim().isLength({ max: 100 }).withMessage('Search is too long.'),
  query('department').optional().isInt({ min: 1 }).withMessage('Invalid department filter.').toInt(),
  employeeStatusRule,
  query('sort')
    .optional()
    .isIn(Object.keys(EMPLOYEE_SORT_COLUMNS))
    .withMessage('Unsupported sort field.'),
  query('order').optional().isIn(['asc', 'desc']).withMessage('Order must be asc or desc.')
];

const employeeBodyRules = [
  body('first_name').trim().isLength({ min: 1, max: 80 }).withMessage('First name is required (max 80 characters).'),
  body('last_name').trim().isLength({ min: 1, max: 80 }).withMessage('Last name is required (max 80 characters).'),
  body('email')
    .trim()
    .isLength({ min: 3, max: 190 })
    .matches(EMAIL_REGEX)
    .withMessage('Enter a valid employee email.'),
  body('phone')
    .optional({ values: 'falsy' })
    .isString()
    .trim()
    .isLength({ max: 30 })
    .withMessage('Phone must be 30 characters or fewer.'),
  body('job_title').trim().isLength({ min: 1, max: 120 }).withMessage('Job title is required.'),
  body('department_id')
    .optional({ values: 'falsy' })
    .isInt({ min: 1 })
    .withMessage('Select a valid department.')
    .toInt(),
  body('salary').isFloat({ min: 0, max: 1000000000 }).withMessage('Salary must be zero or greater.'),
  body('status').isIn(['Active', 'On Leave', 'Inactive']).withMessage('Select a valid status.'),
  body('hire_date').isISO8601().withMessage('Enter a valid hire date.'),
  body('user_id')
    .optional({ values: 'falsy' })
    .isInt({ min: 1 })
    .withMessage('Select a valid user account.')
    .toInt()
];

function employeeValues(bodyValue) {
  return {
    first_name: String(bodyValue.first_name).trim(),
    last_name: String(bodyValue.last_name).trim(),
    email: String(bodyValue.email).trim().toLowerCase(),
    phone: bodyValue.phone ? String(bodyValue.phone).trim() : null,
    job_title: String(bodyValue.job_title).trim(),
    department_id: bodyValue.department_id || null,
    salary: Number(bodyValue.salary),
    status: bodyValue.status,
    hire_date: bodyValue.hire_date,
    user_id: bodyValue.user_id || null
  };
}

async function assertEmployeeLinkAvailable(connection, userId, excludeEmployeeId = null) {
  if (!userId) return;

  const userParams = [userId];
  const [users] = await connection.execute('SELECT id FROM users WHERE id = ?', userParams);
  if (!users.length) throw ApiError.badRequest('The selected user account does not exist.');

  const linkParams = [userId];
  let sql = 'SELECT id FROM employees WHERE user_id = ?';
  if (excludeEmployeeId) {
    sql += ' AND id <> ?';
    linkParams.push(excludeEmployeeId);
  }
  const [links] = await connection.execute(`${sql} LIMIT 1`, linkParams);
  if (links.length) {
    throw new ApiError(409, 'That user account is already linked to another employee.', {
      code: 'USER_ALREADY_LINKED'
    });
  }
}

router.get('/', listRules, handleValidation, async (req, res, next) => {
  try {
    const { page, limit, offset } = resolvePagination(req.query, { defaultLimit: 8 });
    const { column, order } = resolveSort(req.query, EMPLOYEE_SORT_COLUMNS, 'created_at');
    const scope = await employeeReadScope(req.user);

    const where = [scope.clause];
    const params = [...scope.params];

    const search = String(req.query.search || '').trim();
    if (search) {
      where.push('(e.first_name LIKE ? OR e.last_name LIKE ? OR e.email LIKE ? OR e.job_title LIKE ?)');
      const term = likePattern(search);
      params.push(term, term, term, term);
    }
    if (req.query.department) {
      where.push('e.department_id = ?');
      params.push(req.query.department);
    }
    if (req.query.status) {
      where.push('e.status = ?');
      params.push(req.query.status);
    }

    const clause = `WHERE ${where.join(' AND ')}`;

    const [countRows] = await pool.execute(
      `SELECT COUNT(*) AS total ${EMPLOYEE_JOIN} ${clause}`,
      params
    );
    const [rows] = await pool.execute(
      `SELECT ${EMPLOYEE_FIELDS} ${EMPLOYEE_JOIN} ${clause}
       ORDER BY ${column} ${order}, e.id ${order}
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    return sendSuccess(res, {
      employees: rows,
      access: { restricted: scope.restricted },
      pagination: paginationMeta({ page, limit, total: Number(countRows[0].total) })
    });
  } catch (error) {
    return next(error);
  }
});

router.get('/:id', [idParamRule('id')], handleValidation, async (req, res, next) => {
  try {
    // Scoped lookup: a USER without access receives a 404 rather than learning
    // whether the record exists.
    const employee = await findEmployeeForUser(req.params.id, req.user);
    if (!employee) throw ApiError.notFound('Employee not found.');
    return sendSuccess(res, { employee });
  } catch (error) {
    return next(error);
  }
});

router.post('/', requireAdmin, employeeBodyRules, handleValidation, async (req, res, next) => {
  try {
    const values = employeeValues(req.body);

    const employee = await withTransaction(async connection => {
      await assertEmployeeLinkAvailable(connection, values.user_id);

      const [result] = await connection.execute(
        `INSERT INTO employees
           (first_name, last_name, email, phone, job_title, department_id, salary, status, hire_date, user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          values.first_name,
          values.last_name,
          values.email,
          values.phone,
          values.job_title,
          values.department_id,
          values.salary,
          values.status,
          values.hire_date,
          values.user_id
        ]
      );

      await recordAudit(
        {
          actorUserId: req.user.id,
          action: AUDIT_ACTIONS.EMPLOYEE_CREATED,
          resourceType: 'employee',
          resourceId: result.insertId,
          metadata: { status: values.status, linkedUser: Boolean(values.user_id) },
          req
        },
        connection
      );

      const [rows] = await connection.execute(
        `SELECT ${EMPLOYEE_FIELDS} ${EMPLOYEE_JOIN} WHERE e.id = ?`,
        [result.insertId]
      );
      return rows[0];
    });

    return sendSuccess(res, { employee }, { status: 201, message: 'Employee added successfully.' });
  } catch (error) {
    if (error?.code === 'ER_DUP_ENTRY') {
      return next(
        new ApiError(409, 'An employee with this email or linked account already exists.', {
          code: 'EMPLOYEE_DUPLICATE'
        })
      );
    }
    return next(error);
  }
});

router.put(
  '/:id',
  requireAdmin,
  [idParamRule('id'), ...employeeBodyRules],
  handleValidation,
  async (req, res, next) => {
    try {
      const values = employeeValues(req.body);

      const employee = await withTransaction(async connection => {
        const [existingRows] = await connection.execute(
          'SELECT * FROM employees WHERE id = ? FOR UPDATE',
          [req.params.id]
        );
        const existing = existingRows[0];
        if (!existing) throw ApiError.notFound('Employee not found.');

        await assertEmployeeLinkAvailable(connection, values.user_id, req.params.id);

        await connection.execute(
          `UPDATE employees
           SET first_name = ?, last_name = ?, email = ?, phone = ?, job_title = ?, department_id = ?,
               salary = ?, status = ?, hire_date = ?, user_id = ?
           WHERE id = ?`,
          [
            values.first_name,
            values.last_name,
            values.email,
            values.phone,
            values.job_title,
            values.department_id,
            values.salary,
            values.status,
            values.hire_date,
            values.user_id,
            req.params.id
          ]
        );

        const changedFields = Object.entries(values)
          .filter(([key, value]) => {
            const before = existing[key];
            if (key === 'salary') return Number(before) !== Number(value);
            if (key === 'department_id' || key === 'user_id') {
              return (before === null ? null : Number(before)) !== (value === null ? null : Number(value));
            }
            if (before instanceof Date) return false;
            return String(before ?? '') !== String(value ?? '');
          })
          .map(([key]) => key);

        await recordAudit(
          {
            actorUserId: req.user.id,
            action: AUDIT_ACTIONS.EMPLOYEE_UPDATED,
            resourceType: 'employee',
            resourceId: req.params.id,
            metadata: { changedFields },
            req
          },
          connection
        );

        const [rows] = await connection.execute(
          `SELECT ${EMPLOYEE_FIELDS} ${EMPLOYEE_JOIN} WHERE e.id = ?`,
          [req.params.id]
        );
        return rows[0];
      });

      return sendSuccess(res, { employee }, { message: 'Employee updated successfully.' });
    } catch (error) {
      if (error?.code === 'ER_DUP_ENTRY') {
        return next(
          new ApiError(409, 'An employee with this email or linked account already exists.', {
            code: 'EMPLOYEE_DUPLICATE'
          })
        );
      }
      return next(error);
    }
  }
);

router.delete('/:id', requireAdmin, [idParamRule('id')], handleValidation, async (req, res, next) => {
  try {
    await withTransaction(async connection => {
      const [rows] = await connection.execute('SELECT id FROM employees WHERE id = ? FOR UPDATE', [
        req.params.id
      ]);
      if (!rows.length) throw ApiError.notFound('Employee not found.');

      await connection.execute('DELETE FROM employees WHERE id = ?', [req.params.id]);
      await recordAudit(
        {
          actorUserId: req.user.id,
          action: AUDIT_ACTIONS.EMPLOYEE_DELETED,
          resourceType: 'employee',
          resourceId: req.params.id,
          metadata: {},
          req
        },
        connection
      );
    });

    return sendSuccess(res, {}, { message: 'Employee deleted successfully.' });
  } catch (error) {
    return next(error);
  }
});

export default router;
