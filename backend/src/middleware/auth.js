import jwt from 'jsonwebtoken';
import pool from '../config/db.js';

export async function requireAuth(req, res, next) {
  try {
    const token = req.cookies[process.env.COOKIE_NAME || 'ems_token'];
    if (!token) return res.status(401).json({ message: 'Please log in to continue.' });

    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const [rows] = await pool.execute(
      'SELECT id, name, email, created_at FROM users WHERE id = ?',
      [payload.sub]
    );
    if (!rows.length) return res.status(401).json({ message: 'Account not found.' });

    req.user = rows[0];
    next();
  } catch {
    return res.status(401).json({ message: 'Your session is invalid or has expired.' });
  }
}
