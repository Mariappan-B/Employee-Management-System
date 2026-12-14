import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { env } from '../../src/config/env.js';

const DATABASE_DIR = fileURLToPath(new URL('../../../database/', import.meta.url));
const DATABASE_NAME_PATTERN = /^[A-Za-z0-9_]+$/;

function assertDatabaseName(databaseName) {
  if (!DATABASE_NAME_PATTERN.test(databaseName)) {
    throw new Error('Database name may only contain letters, numbers and underscores.');
  }
}

function connectionOptions(extra = {}) {
  return {
    host: env.db.host,
    port: env.db.port,
    user: env.db.user,
    password: env.db.password,
    allowPublicKeyRetrieval: true,
    charset: 'utf8mb4',
    ...extra
  };
}

async function createServerConnection(extra = {}) {
  return mysql.createConnection(connectionOptions(extra));
}

export async function ensureDatabase(databaseName = env.db.name) {
  assertDatabaseName(databaseName);
  const connection = await createServerConnection();
  try {
    await connection.query(
      `CREATE DATABASE IF NOT EXISTS \`${databaseName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
  } finally {
    await connection.end();
  }
}

/**
 * Test helper only. Drops and recreates a database so automated tests start
 * from a clean state. Never call this against a database you want to keep.
 */
export async function dropAndCreateDatabase(databaseName) {
  assertDatabaseName(databaseName);
  const connection = await createServerConnection();
  try {
    await connection.query(`DROP DATABASE IF EXISTS \`${databaseName}\``);
    await connection.query(
      `CREATE DATABASE \`${databaseName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
  } finally {
    await connection.end();
  }
}

async function readBaseSchema() {
  const raw = await readFile(join(DATABASE_DIR, 'schema.sql'), 'utf8');
  return raw
    .replace(/CREATE\s+DATABASE[\s\S]*?;\s*/i, '')
    .replace(/^\s*USE\s+[`"]?[A-Za-z0-9_]+[`"]?\s*;\s*/im, '');
}

async function applyBaseSchema(connection) {
  const sql = await readBaseSchema();
  await connection.query(sql);
}

async function listMigrationFiles() {
  const entries = await readdir(join(DATABASE_DIR, 'migrations'));
  return entries.filter(name => name.endsWith('.sql')).sort();
}

/**
 * Creates the database when missing, applies the base schema for a fresh
 * installation, then applies every migration that has not run yet. Migration
 * files are idempotent, so an interrupted run can safely be repeated.
 */
export async function runMigrations({ databaseName = env.db.name, logger = () => {} } = {}) {
  assertDatabaseName(databaseName);
  await ensureDatabase(databaseName);

  const connection = await createServerConnection({
    database: databaseName,
    multipleStatements: true
  });

  try {
    const [tables] = await connection.query(
      `SELECT COUNT(*) AS total FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME IN ('users', 'employees', 'departments')`,
      [databaseName]
    );

    if (Number(tables[0].total) !== 3) {
      logger('No base schema found. Applying database/schema.sql for a fresh installation.');
      await applyBaseSchema(connection);
    }

    await connection.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         name VARCHAR(190) NOT NULL,
         applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
         PRIMARY KEY (name)
       ) ENGINE=InnoDB`
    );

    const [appliedRows] = await connection.query('SELECT name FROM schema_migrations');
    const applied = new Set(appliedRows.map(row => row.name));
    const files = await listMigrationFiles();
    const appliedNow = [];

    for (const file of files) {
      if (applied.has(file)) continue;
      logger(`Applying migration ${file}...`);
      const sql = await readFile(join(DATABASE_DIR, 'migrations', file), 'utf8');
      await connection.query(sql);
      await connection.query('INSERT INTO schema_migrations (name) VALUES (?)', [file]);
      appliedNow.push(file);
    }

    return {
      database: databaseName,
      applied: appliedNow,
      alreadyApplied: files.filter(file => applied.has(file))
    };
  } finally {
    await connection.end();
  }
}

export { DATABASE_DIR };
