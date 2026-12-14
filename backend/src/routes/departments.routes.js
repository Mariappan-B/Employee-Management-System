import { Router } from 'express';
import pool from '../config/db.js';
import { authenticate } from '../middleware/authenticate.js';
import { sendSuccess } from '../utils/response.js';

const router = Router();
router.use(authenticate);

router.get('/', async (req, res, next) => {
  try {
    const [rows] = await pool.execute('SELECT id, name FROM departments ORDER BY name');
    return sendSuccess(res, { departments: rows });
  } catch (error) {
    return next(error);
  }
});

export default router;
