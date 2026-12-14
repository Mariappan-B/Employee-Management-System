// Shared test harness. Environment overrides must happen before the app
// modules (and src/config/env.js) are imported, so this file sets them first
// and then dynamically imports the application.
process.env.NODE_ENV = 'test';
process.env.DB_NAME = process.env.TEST_DB_NAME || 'employee_management_test';
process.env.BCRYPT_ROUNDS = process.env.BCRYPT_ROUNDS || '4';
process.env.RATE_LIMIT_API_MAX ??= '100000';
process.env.RATE_LIMIT_LOGIN_MAX ??= '1000';
process.env.RATE_LIMIT_REGISTER_MAX ??= '1000';
process.env.RATE_LIMIT_PASSWORD_RESET_MAX ??= '1000';
process.env.DEV_EXPOSE_RESET_TOKEN = 'true';
process.env.LOGIN_MAX_ATTEMPTS ??= '5';
process.env.LOGIN_LOCK_MINUTES ??= '15';

const { dropAndCreateDatabase, runMigrations } = await import('../scripts/lib/migrate.js');
await dropAndCreateDatabase(process.env.DB_NAME);
await runMigrations({ databaseName: process.env.DB_NAME });

const { default: app } = await import('../src/app.js');
const { default: pool, withTransaction } = await import('../src/config/db.js');
const { env } = await import('../src/config/env.js');
const { hashPassword } = await import('../src/utils/password.js');
const { resetRateLimiters } = await import('../src/middleware/rateLimit.js');

export { pool, withTransaction, env, hashPassword, resetRateLimiters };

export const TEST_ORIGIN = 'http://localhost:5173';
export const PASSWORD = 'Test!Str0ng#Pass2026';
export const ADMIN_PASSWORD = 'Adm1n!Str0ng#Pass2026';
export const USER_PASSWORD = 'Us3r!Str0ng#Pass2026';
export const OTHER_PASSWORD = '0ther!Str0ng#Pass2026';

let server;
let baseUrl;

export async function startServer() {
  if (server) return baseUrl;
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  return baseUrl;
}

export async function stopServer() {
  if (server) {
    await new Promise(resolve => server.close(resolve));
    server = null;
  }
  await pool.end().catch(() => {});
}

export function getApiBaseUrl() {
  return baseUrl;
}

export async function resetTestData() {
  await pool.query('DELETE FROM audit_logs');
  await pool.query('DELETE FROM employees');
  await pool.query('DELETE FROM users');
  await pool.execute("UPDATE system_settings SET setting_value = 'true' WHERE setting_key = 'registration_enabled'");
  await pool.execute("UPDATE system_settings SET setting_value = 'own' WHERE setting_key = 'employee_visibility'");
  resetRateLimiters();
}

function parseSetCookie(header) {
  const [pair] = header.split(';');
  const separator = pair.indexOf('=');
  const name = pair.slice(0, separator).trim();
  const value = pair.slice(separator + 1);
  const expired = /expires=thu, 01 jan 1970/i.test(header) || /max-age=0\b/i.test(header);
  return { name, value, expired };
}

/**
 * Minimal cookie-aware API client. The backend rotates/clears cookies, so the
 * client keeps a jar and mirrors browser behaviour for CSRF headers.
 */
export function createClient() {
  const cookies = new Map();
  let csrfToken = null;

  async function request(
    method,
    path,
    { body, headers = {}, includeCsrf = true, csrfTokenOverride = undefined, origin = TEST_ORIGIN } = {}
  ) {
    const targetHeaders = { ...headers };
    const unsafe = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);

    if (origin) targetHeaders.Origin = origin;
    if (body !== undefined) targetHeaders['Content-Type'] = 'application/json';

    if (unsafe && includeCsrf) {
      if (!csrfToken) await client.getCsrf();
      const token = csrfTokenOverride !== undefined ? csrfTokenOverride : csrfToken;
      if (token) targetHeaders['X-CSRF-Token'] = token;
    }

    if (cookies.size) {
      targetHeaders.Cookie = [...cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
    }

    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: targetHeaders,
      body: body === undefined ? undefined : JSON.stringify(body)
    });

    for (const header of response.headers.getSetCookie()) {
      const parsed = parseSetCookie(header);
      if (parsed.expired) cookies.delete(parsed.name);
      else cookies.set(parsed.name, parsed.value);
    }

    const text = await response.text();
    let parsedBody = null;
    if (text) {
      try {
        parsedBody = JSON.parse(text);
      } catch {
        parsedBody = null;
      }
    }

    return {
      status: response.status,
      headers: response.headers,
      body: parsedBody,
      text,
      getSetCookie: () => response.headers.getSetCookie()
    };
  }

  const client = {
    cookies,
    request,
    get: (path, options) => request('GET', path, options),
    post: (path, body, options) => request('POST', path, { ...options, body }),
    put: (path, body, options) => request('PUT', path, { ...options, body }),
    patch: (path, body, options) => request('PATCH', path, { ...options, body }),
    del: (path, options) => request('DELETE', path, options),
    async getCsrf() {
      const response = await request('GET', '/auth/csrf', { includeCsrf: false });
      csrfToken = response.body?.data?.csrfToken || null;
      return csrfToken;
    },
    setCsrfToken(token) {
      csrfToken = token;
    },
    clearCsrfToken() {
      csrfToken = null;
    },
    setCookie(name, value) {
      cookies.set(name, value);
    },
    getCookie(name) {
      return cookies.get(name);
    },
    cookieHeader() {
      return [...cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
    }
  };

  return client;
}

export async function createUserDirect({
  name = 'Test User',
  email,
  password = PASSWORD,
  role = 'USER',
  status = 'ACTIVE'
}) {
  if (!email) throw new Error('createUserDirect requires an email');
  const passwordHash = await hashPassword(password);
  const [result] = await pool.execute(
    `INSERT INTO users (name, email, password_hash, role, status)
     VALUES (?, ?, ?, ?, ?)`,
    [name, email.toLowerCase(), passwordHash, role, status]
  );
  const [rows] = await pool.execute('SELECT * FROM users WHERE id = ?', [result.insertId]);
  return { ...rows[0], password };
}

export async function createEmployeeDirect({
  firstName = 'Test',
  lastName = 'Employee',
  email,
  userId = null,
  status = 'Active',
  departmentId = 1
}) {
  if (!email) throw new Error('createEmployeeDirect requires an email');
  const [result] = await pool.execute(
    `INSERT INTO employees
       (first_name, last_name, email, user_id, job_title, department_id, salary, status, hire_date)
     VALUES (?, ?, ?, ?, 'Engineer', ?, 50000, ?, '2024-01-15')`,
    [firstName, lastName, email.toLowerCase(), userId, departmentId, status]
  );
  const [rows] = await pool.execute('SELECT * FROM employees WHERE id = ?', [result.insertId]);
  return rows[0];
}

export async function login(client, email, password) {
  return client.post('/auth/login', { email, password });
}

export async function loginOrThrow(client, email, password) {
  const response = await login(client, email, password);
  if (response.status !== 200) {
    throw new Error(`Login failed for ${email}: ${response.status} ${response.text}`);
  }
  return response;
}

export async function createAdminClient(email = 'admin.one@example.com', password = ADMIN_PASSWORD) {
  const user = await createUserDirect({ name: 'Admin One', email, password, role: 'ADMIN' });
  const client = createClient();
  await loginOrThrow(client, email, password);
  return { user, client };
}

export async function createUserClient(email = 'user.one@example.com', password = USER_PASSWORD) {
  const user = await createUserDirect({ name: 'User One', email, password, role: 'USER' });
  const client = createClient();
  await loginOrThrow(client, email, password);
  return { user, client };
}

export function employeePayload(overrides = {}) {
  return {
    first_name: 'New',
    last_name: 'Hire',
    email: 'new.hire@example.com',
    phone: '+91 98765 43210',
    job_title: 'Designer',
    department_id: 1,
    salary: 65000,
    status: 'Active',
    hire_date: '2025-02-01',
    ...overrides
  };
}

export async function fetchAuditLogs(adminClient, queryString = '') {
  return adminClient.get(`/audit-logs?limit=100${queryString ? `&${queryString}` : ''}`);
}

export async function countActiveAdmins() {
  const [rows] = await pool.execute(
    "SELECT COUNT(*) AS total FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE'"
  );
  return Number(rows[0].total);
}
