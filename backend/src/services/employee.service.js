import pool from '../config/db.js';
import { ROLES } from '../middleware/authenticate.js';
import { EMPLOYEE_VISIBILITY, getEmployeeVisibility } from './settings.service.js';

export const EMPLOYEE_FIELDS = `e.id, e.first_name, e.last_name, e.email, e.phone, e.job_title,
  e.department_id, d.name AS department_name, e.salary, e.status,
  DATE_FORMAT(e.hire_date, '%Y-%m-%d') AS hire_date, e.user_id, u.name AS linked_user_name,
  e.created_at, e.updated_at`;

export const EMPLOYEE_JOIN = `FROM employees e
  LEFT JOIN departments d ON d.id = e.department_id
  LEFT JOIN users u ON u.id = e.user_id`;

/**
 * Central place for employee read authorization. ADMINs see everything; USERs
 * see either their own linked record or all records read-only depending on the
 * employee_visibility system setting.
 */
export async function employeeReadScope(user) {
  if (user.role === ROLES.ADMIN) return { clause: '1 = 1', params: [], restricted: false };

  const visibility = await getEmployeeVisibility();
  if (visibility === EMPLOYEE_VISIBILITY.ALL) {
    return { clause: '1 = 1', params: [], restricted: false };
  }

  return { clause: 'e.user_id = ?', params: [user.id], restricted: true };
}

export async function findEmployeeForUser(id, user, executor = pool) {
  const scope = await employeeReadScope(user);
  const [rows] = await executor.execute(
    `SELECT ${EMPLOYEE_FIELDS} ${EMPLOYEE_JOIN} WHERE e.id = ? AND ${scope.clause}`,
    [id, ...scope.params]
  );
  return rows[0] || null;
}
