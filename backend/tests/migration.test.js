import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import mysql from 'mysql2/promise';
import { env, hashPassword, stopServer } from './helpers.js';
import { dropAndCreateDatabase, runMigrations } from '../scripts/lib/migrate.js';

const MIGRATION_DB = 'employee_management_migration_test';
let connection;
let legacyHash;

async function adminConnection() {
  return mysql.createConnection({
    host: env.db.host,
    port: env.db.port,
    user: env.db.user,
    password: env.db.password,
    multipleStatements: true
  });
}

before(async () => {
  await dropAndCreateDatabase(MIGRATION_DB);
  connection = await mysql.createConnection({
    host: env.db.host,
    port: env.db.port,
    user: env.db.user,
    password: env.db.password,
    database: MIGRATION_DB,
    multipleStatements: true
  });

  legacyHash = await hashPassword('Legacy!Str0ng#Pass');

  await connection.query(`
    CREATE TABLE users (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(100) NOT NULL,
      email VARCHAR(190) NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_users_email (email)
    ) ENGINE=InnoDB;

    CREATE TABLE departments (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      name VARCHAR(100) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_departments_name (name)
    ) ENGINE=InnoDB;

    CREATE TABLE employees (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      first_name VARCHAR(80) NOT NULL,
      last_name VARCHAR(80) NOT NULL,
      email VARCHAR(190) NOT NULL,
      phone VARCHAR(30) NULL,
      job_title VARCHAR(120) NOT NULL,
      department_id BIGINT UNSIGNED NULL,
      salary DECIMAL(12,2) NOT NULL DEFAULT 0,
      status ENUM('Active', 'On Leave', 'Inactive') NOT NULL DEFAULT 'Active',
      hire_date DATE NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (id),
      UNIQUE KEY uq_employees_email (email),
      KEY idx_employees_department (department_id),
      CONSTRAINT fk_employees_department FOREIGN KEY (department_id) REFERENCES departments(id)
        ON UPDATE CASCADE ON DELETE SET NULL
    ) ENGINE=InnoDB;

    INSERT INTO departments (name) VALUES ('Engineering');
  `);

  await connection.execute(
    "INSERT INTO users (name, email, password_hash) VALUES ('Legacy User', 'legacy.user@example.com', ?), ('Legacy Admin', 'legacy.admin@example.com', ?)",
    [legacyHash, legacyHash]
  );
  await connection.execute(
    `INSERT INTO employees
       (first_name, last_name, email, job_title, department_id, salary, status, hire_date)
     VALUES ('Legacy', 'Employee', 'legacy.user@example.com', 'Engineer', 1, 80000, 'Active', '2020-06-01'),
            ('Unlinked', 'Employee', 'unlinked.employee@example.com', 'Analyst', 1, 60000, 'On Leave', '2021-07-01')`
  );
});

after(async () => {
  if (connection) await connection.end().catch(() => {});
  const admin = await adminConnection();
  await admin.query(`DROP DATABASE IF EXISTS \`${MIGRATION_DB}\``);
  await admin.end();
  await stopServer();
});

test('migrates a legacy schema without losing records', async () => {
  const result = await runMigrations({ databaseName: MIGRATION_DB });
  assert.deepEqual(result.applied, ['001_rbac_and_security.sql']);

  const [users] = await connection.query('SELECT * FROM users ORDER BY id');
  assert.equal(users.length, 2);
  assert.ok(users.every(user => user.role === 'USER'));
  assert.ok(users.every(user => user.status === 'ACTIVE'));
  assert.ok(users.every(user => user.password_hash === legacyHash));

  const [employees] = await connection.query('SELECT * FROM employees ORDER BY id');
  assert.equal(employees.length, 2);
  assert.equal(employees[0].first_name, 'Legacy');
  assert.equal(employees[1].status, 'On Leave');

  const legacyUser = users.find(user => user.email === 'legacy.user@example.com');
  assert.equal(Number(employees[0].user_id), Number(legacyUser.id));
  assert.equal(employees[1].user_id, null);

  const [columns] = await connection.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users'`,
    [MIGRATION_DB]
  );
  const columnNames = columns.map(column => column.COLUMN_NAME);
  for (const required of [
    'role',
    'status',
    'failed_login_attempts',
    'locked_until',
    'last_login_at',
    'password_reset_token_hash',
    'password_reset_expires_at',
    'token_version'
  ]) {
    assert.ok(columnNames.includes(required), `users.${required} should exist`);
  }

  const [settings] = await connection.query(
    'SELECT setting_key, setting_value FROM system_settings ORDER BY setting_key'
  );
  assert.deepEqual(
    settings.map(row => [row.setting_key, row.setting_value]),
    [
      ['employee_visibility', 'own'],
      ['registration_enabled', 'true']
    ]
  );

  const [auditTables] = await connection.query(
    `SELECT TABLE_NAME FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'audit_logs'`,
    [MIGRATION_DB]
  );
  assert.equal(auditTables.length, 1);
});

test('is idempotent and preserves data on a second run', async () => {
  const rerun = await runMigrations({ databaseName: MIGRATION_DB });
  assert.deepEqual(rerun.applied, []);
  assert.ok(rerun.alreadyApplied.includes('001_rbac_and_security.sql'));

  const [employees] = await connection.query('SELECT COUNT(*) AS total FROM employees');
  assert.equal(Number(employees[0].total), 2);

  const [users] = await connection.query('SELECT COUNT(*) AS total FROM users');
  assert.equal(Number(users[0].total), 2);
});
