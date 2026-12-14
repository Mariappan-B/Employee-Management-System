import { Router } from 'express';
import { query } from 'express-validator';
import pool from '../config/db.js';
import { authenticate, requireAdmin } from '../middleware/authenticate.js';
import { handleValidation } from '../middleware/validate.js';
import { paginationMeta, resolvePagination } from '../utils/pagination.js';
import { sendSuccess } from '../utils/response.js';
import { paginationRules } from '../validators/common.js';

const router = Router();
router.use(authenticate, requireAdmin);

function parseMetadata(value) {
  if (!value) return null;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

const listRules = [
  ...paginationRules,
  query('action')
    .optional()
    .isString()
    .trim()
    .matches(/^[a-z0-9_.]{3,64}$/)
    .withMessage('Invalid action filter.'),
  query('actorId').optional().isInt({ min: 1 }).withMessage('Invalid actor filter.').toInt(),
  query('from').optional().isISO8601().withMessage('Invalid start date.'),
  query('to').optional().isISO8601().withMessage('Invalid end date.')
];

router.get('/actions', async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      'SELECT DISTINCT action FROM audit_logs ORDER BY action ASC'
    );
    return sendSuccess(res, { actions: rows.map(row => row.action) });
  } catch (error) {
    return next(error);
  }
});

router.get('/', listRules, handleValidation, async (req, res, next) => {
  try {
    const { page, limit, offset } = resolvePagination(req.query, { defaultLimit: 20 });
    const where = [];
    const params = [];

    if (req.query.action) {
      where.push('a.action = ?');
      params.push(req.query.action);
    }
    if (req.query.actorId) {
      where.push('a.actor_user_id = ?');
      params.push(req.query.actorId);
    }
    if (req.query.from) {
      where.push('a.created_at >= ?');
      params.push(req.query.from);
    }
    if (req.query.to) {
      where.push('a.created_at <= ?');
      params.push(req.query.to);
    }

    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const [countRows] = await pool.execute(
      `SELECT COUNT(*) AS total FROM audit_logs a ${clause}`,
      params
    );

    const [rows] = await pool.execute(
      `SELECT a.id, a.action, a.resource_type, a.resource_id, a.actor_user_id,
              a.ip_address, a.user_agent, a.metadata, a.created_at,
              u.name AS actor_name, u.email AS actor_email
       FROM audit_logs a
       LEFT JOIN users u ON u.id = a.actor_user_id
       ${clause}
       ORDER BY a.id DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    const logs = rows.map(row => ({
      id: Number(row.id),
      action: row.action,
      resourceType: row.resource_type,
      resourceId: row.resource_id,
      actor: row.actor_user_id
        ? { id: Number(row.actor_user_id), name: row.actor_name, email: row.actor_email }
        : null,
      ipAddress: row.ip_address,
      userAgent: row.user_agent,
      metadata: parseMetadata(row.metadata),
      createdAt: row.created_at
    }));

    return sendSuccess(res, {
      logs,
      pagination: paginationMeta({ page, limit, total: Number(countRows[0].total) })
    });
  } catch (error) {
    return next(error);
  }
});

export default router;
