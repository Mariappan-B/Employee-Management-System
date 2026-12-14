import app from './app.js';
import pool from './config/db.js';
import { env } from './config/env.js';

async function start() {
  try {
    await pool.query('SELECT 1');
    console.log('MySQL connected successfully.');

    const server = app.listen(env.port, () => {
      console.log(`API running at http://localhost:${env.port} (${env.nodeEnv})`);
    });

    const shutdown = async signal => {
      console.log(`Received ${signal}. Shutting down...`);
      server.close(async () => {
        await pool.end();
        process.exit(0);
      });
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  } catch (error) {
    console.error('Unable to connect to MySQL:', error.message);
    process.exit(1);
  }
}

start();
