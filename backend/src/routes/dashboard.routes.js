import { Router } from 'express';
import pool from '../config/db.js';
import { authenticate, ROLES } from '../middleware/authenticate.js';
import {
  EMPLOYEE_FIELDS,
  EMPLOYEE_JOIN,
  employeeReadScope
} from '../services/employee.service.js';
import { getEmployeeVisibility } from '../services/settings.service.js';
import { sendSuccess } from '../utils/response.js';

const router = Router();
router.use(authenticate);

async function adminDashboard(user) {
  const [[employeeTotals]] = await pool.execute(`
    SELECT COUNT(*) AS total,
      COALESCE(SUM(status = 'Active'), 0) AS active,
      COALESCE(SUM(status = 'On Leave'), 0) AS on_leave,
      COALESCE(SUM(status = 'Inactive'), 0) AS inactive
    FROM employees
  `);

  const [[userTotals]] = await pool.execute(`
    SELECT COUNT(*) AS total,
      COALESCE(SUM(status = 'ACTIVE'), 0) AS active,
      COALESCE(SUM(status = 'INACTIVE'), 0) AS inactive,
      COALESCE(SUM(status = 'LOCKED'), 0) AS locked
    FROM users
  `);

  const [departments] = await pool.execute(`
    SELECT d.id, d.name, COUNT(e.id) AS employee_count
    FROM departments d
    LEFT JOIN employees e ON e.department_id = d.id
    GROUP BY d.id, d.name
    ORDER BY employee_count DESC, d.name
  `);

  const [recentEmployees] = await pool.execute(`
    SELECT id, first_name, last_name, job_title, status, created_at
    FROM employees ORDER BY created_at DESC, id DESC LIMIT 5
  `);

  const [recentActivities] = await pool.execute(`
    SELECT a.id, a.action, a.resource_type, a.resource_id, a.created_at,
           u.name AS actor_name
    FROM audit_logs a
    LEFT JOIN users u ON u.id = a.actor_user_id
    ORDER BY a.id DESC
    LIMIT 8
  `);

  return {
    scope: 'admin',
    employees: {
      total: Number(employeeTotals.total || 0),
      active: Number(employeeTotals.active || 0),
      onLeave: Number(employeeTotals.on_leave || 0),
      inactive: Number(employeeTotals.inactive || 0)
    },
    users: {
      total: Number(userTotals.total || 0),
      active: Number(userTotals.active || 0),
      inactive: Number(userTotals.inactive || 0),
      locked: Number(userTotals.locked || 0)
    },
    departments,
    recentEmployees,
    recentActivities,
    permissions: { canManageEmployees: true, canManageUsers: true, isAdmin: true }
  };
}

async function userDashboard(user) {
  const scope = await employeeReadScope(user);
  const visibility = await getEmployeeVisibility();

  const [countRows] = await pool.execute(
    `SELECT COUNT(*) AS total ${EMPLOYEE_JOIN} WHERE ${scope.clause}`,
    scope.params
  );

  const [items] = await pool.execute(
    `SELECT ${EMPLOYEE_FIELDS} ${EMPLOYEE_JOIN}
     WHERE ${scope.clause}
     ORDER BY e.created_at DESC, e.id DESC
     LIMIT 5`,
    scope.params
  );

  // The linked employee record is always readable by its owner, regardless of
  // the directory visibility setting.
  const [linkedRows] = await pool.execute(
    `SELECT ${EMPLOYEE_FIELDS} ${EMPLOYEE_JOIN} WHERE e.user_id = ? LIMIT 1`,
    [user.id]
  );

  return {
    scope: 'user',
    account: {
      role: user.role,
      status: user.status,
      lastLoginAt: user.last_login_at,
      createdAt: user.created_at
    },
    profile: linkedRows[0] || null,
    visibility,
    permittedEmployees: {
      total: Number(countRows[0].total || 0),
      items
    },
    permissions: {
      role: user.role,
      isAdmin: user.role === ROLES.ADMIN,
      canManageEmployees: false,
      canManageUsers: false,
      canReadAllEmployees: !scope.restricted
    }
  };
}

router.get('/stats', async (req, res, next) => {
  try {
    const data = req.user.role === ROLES.ADMIN ? await adminDashboard(req.user) : await userDashboard(req.user);
    return sendSuccess(res, data);
  } catch (error) {
    return next(error);
  }
});

export default router;
