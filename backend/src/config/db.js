import mysql from 'mysql2/promise';
import { env } from './env.js';

const pool = mysql.createPool({
  host: env.db.host,
  port: env.db.port,
  user: env.db.user,
  password: env.db.password,
  allowPublicKeyRetrieval: true,
  database: env.db.name,
  waitForConnections: true,
  connectionLimit: env.db.connectionLimit,
  queueLimit: 0,
  decimalNumbers: true,
  charset: 'utf8mb4',
  timezone: 'local'
});

/**
 * Runs a callback inside a database transaction. The callback receives the
 * dedicated connection and must use it for every statement so the whole unit
 * of work commits or rolls back together.
 */
export async function withTransaction(callback) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await callback(connection);
    await connection.commit();
    return result;
  } catch (error) {
    try {
      await connection.rollback();
    } catch {
      // Ignore rollback failures; the original error is more useful.
    }
    throw error;
  } finally {
    connection.release();
  }
}

export default pool;
