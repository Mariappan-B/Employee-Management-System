import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TEST_ORIGIN,
  USER_PASSWORD,
  createAdminClient,
  createClient,
  createEmployeeDirect,
  createUserDirect,
  employeePayload,
  getApiBaseUrl,
  loginOrThrow,
  pool,
  resetTestData,
  startServer,
  stopServer
} from './helpers.js';
import { recordAudit } from '../src/services/audit.service.js';

let adminClient;
let userClient;
let adminUser;

before(async () => {
  await startServer();
});

after(async () => {
  await stopServer();
});

beforeEach(async () => {
  await resetTestData();
  const admin = await createAdminClient('security.admin@example.com');
  adminUser = admin.user;
  adminClient = admin.client;

  const user = await createUserDirect({
    name: 'Security User',
    email: 'security.user@example.com',
    password: USER_PASSWORD
  });
  userClient = createClient();
  await loginOrThrow(userClient, user.email, USER_PASSWORD);

  await createEmployeeDirect({ email: 'security.employee.one@example.com' });
  await createEmployeeDirect({ email: 'security.employee.two@example.com' });
});

test('rejects state-changing requests without a matching CSRF token', async () => {
  const missing = await adminClient.post('/employees', employeePayload(), {
    includeCsrf: false
  });
  assert.equal(missing.status, 403);
  assert.equal(missing.body.code, 'CSRF_INVALID');

  const wrong = await adminClient.post('/employees', employeePayload(), {
    csrfTokenOverride: 'x'.repeat(64)
  });
  assert.equal(wrong.status, 403);
  assert.equal(wrong.body.code, 'CSRF_INVALID');

  const valid = await adminClient.post(
    '/employees',
    employeePayload({ email: 'csrf.allowed@example.com' })
  );
  assert.equal(valid.status, 201);
});

test('rejects cross-origin state-changing requests', async () => {
  const response = await adminClient.post('/employees', employeePayload(), {
    origin: 'https://evil.example'
  });
  assert.equal(response.status, 403);
  assert.equal(response.body.code, 'CSRF_ORIGIN_REJECTED');
});

test('sets security headers and request ids', async () => {
  const response = await createClient().get('/health');

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-powered-by'), null);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.ok(response.headers.get('content-security-policy'));
  assert.match(response.headers.get('x-request-id'), /^[0-9a-f-]{36}$/);
});

test('CORS only exposes allowed origins', async () => {
  const allowed = await createClient().get('/health', { origin: TEST_ORIGIN });
  assert.equal(allowed.headers.get('access-control-allow-origin'), TEST_ORIGIN);
  assert.equal(allowed.headers.get('access-control-allow-credentials'), 'true');

  const blocked = await createClient().get('/health', { origin: 'https://evil.example' });
  assert.equal(blocked.headers.get('access-control-allow-origin'), null);
});

test('resists SQL injection in login, search, filters and sorting', async () => {
  const injectionLogin = await adminClient.post('/auth/login', {
    email: "a'or'1'='1@example.com",
    password: "' OR '1'='1"
  });
  assert.equal(injectionLogin.status, 401);

  const search = await adminClient.get(
    `/employees?search=${encodeURIComponent("' OR 1=1 --")}`
  );
  assert.equal(search.status, 200);
  assert.equal(search.body.data.pagination.total, 0);

  const department = await adminClient.get(
    `/employees?department=${encodeURIComponent('1 OR 1=1')}`
  );
  assert.equal(department.status, 400);

  const sort = await adminClient.get(
    `/employees?sort=${encodeURIComponent('created_at; DROP TABLE employees')}`
  );
  assert.equal(sort.status, 400);

  const searchWildcard = await adminClient.get(
    `/employees?search=${encodeURIComponent('%')}`
  );
  assert.equal(searchWildcard.status, 200);
  assert.equal(searchWildcard.body.data.pagination.total, 0, 'LIKE wildcards must be escaped');

  const [tables] = await pool.execute(
    "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'employees'"
  );
  assert.equal(tables.length, 1);
});

test('rejects invalid request payloads with structured errors', async () => {
  const invalidRegister = await createClient().post('/auth/register', {
    name: 'X',
    email: 'not-an-email',
    password: 'short'
  });
  assert.equal(invalidRegister.status, 400);
  assert.equal(invalidRegister.body.code, 'VALIDATION_ERROR');
  assert.ok(
    invalidRegister.body.errors.some(error => error.field === 'email') &&
      invalidRegister.body.errors.some(error => error.field === 'password')
  );

  const missingFields = await adminClient.post('/employees', { first_name: 'Only' });
  assert.equal(missingFields.status, 400);

  const negativeSalary = await adminClient.post(
    '/employees',
    employeePayload({ salary: -100, email: 'negative.salary@example.com' })
  );
  assert.equal(negativeSalary.status, 400);

  const invalidId = await adminClient.get('/employees/abc');
  assert.equal(invalidId.status, 400);

  const emptyPatch = await adminClient.patch('/users/1', {});
  assert.equal(emptyPatch.status, 400);

  const invalidPage = await adminClient.get('/employees?page=0');
  assert.equal(invalidPage.status, 400);
});

test('prevents mass assignment of protected fields', async () => {
  const employee = await adminClient.post(
    '/employees',
    employeePayload({
      email: 'mass.assignment@example.com',
      id: 999999,
      created_at: '2000-01-01T00:00:00.000Z',
      owner_id: 42
    })
  );
  assert.equal(employee.status, 201);
  assert.notEqual(employee.body.data.employee.id, 999999);
  assert.ok(new Date(employee.body.data.employee.created_at).getFullYear() >= 2026);

  const createdUser = await adminClient.post('/users', {
    name: 'Mass Assignment',
    email: 'mass.user@example.com',
    password: 'Man4ged!Str0ng#Pass',
    role: 'USER',
    token_version: 99,
    failed_login_attempts: 77,
    password_hash: 'plaintext'
  });
  assert.equal(createdUser.status, 201);

  const [rows] = await pool.execute(
    'SELECT token_version, failed_login_attempts, password_hash FROM users WHERE id = ?',
    [createdUser.body.data.user.id]
  );
  assert.equal(rows[0].token_version, 0);
  assert.equal(rows[0].failed_login_attempts, 0);
  assert.match(rows[0].password_hash, /^\$2[aby]\$/);

  const patched = await adminClient.patch(`/users/${createdUser.body.data.user.id}`, {
    name: 'Mass Renamed',
    failed_login_attempts: 500,
    role: 'USER'
  });
  assert.equal(patched.status, 200);

  const [afterPatch] = await pool.execute(
    'SELECT failed_login_attempts FROM users WHERE id = ?',
    [createdUser.body.data.user.id]
  );
  assert.equal(afterPatch[0].failed_login_attempts, 0);
});

test('rejects oversized request bodies', async () => {
  const response = await adminClient.post('/auth/login', {
    email: 'huge@example.com',
    password: 'a'.repeat(200000)
  });

  assert.equal(response.status, 413);
  assert.equal(response.body.code, 'PAYLOAD_TOO_LARGE');
});

test('returns safe error bodies without database internals', async () => {
  const missing = await adminClient.get('/employees/999999');
  assert.equal(missing.status, 404);
  assert.equal(missing.body.success, false);
  assert.ok(missing.body.requestId);
  assert.ok(!missing.text.includes('ER_'));
  assert.ok(!missing.text.includes('at '));
  assert.ok(!missing.text.toLowerCase().includes('sql'));

  const csrfToken = await adminClient.getCsrf();
  const malformed = await fetch(`${getApiBaseUrl()}/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': csrfToken,
      Cookie: adminClient.cookieHeader(),
      Origin: TEST_ORIGIN
    },
    body: '{"email":'
  });
  assert.equal(malformed.status, 400);
  const body = await malformed.json();
  assert.equal(body.code, 'INVALID_JSON');
});

test('strips secrets from audit metadata', async () => {
  await recordAudit({
    action: 'auth.login.success',
    metadata: {
      email: 'audit@example.com',
      password: 'SuperSecret!123',
      nested: {
        token: 'abc123',
        authorization: 'Bearer topsecret',
        refresh_token: 'refresh',
        note: 'allowed'
      }
    }
  });

  const [rows] = await pool.execute(
    "SELECT metadata FROM audit_logs WHERE action = 'auth.login.success' ORDER BY id DESC LIMIT 1"
  );
  const metadata =
    typeof rows[0].metadata === 'string' ? JSON.parse(rows[0].metadata) : rows[0].metadata;

  assert.equal(metadata.password, '[redacted]');
  assert.equal(metadata.nested.token, '[redacted]');
  assert.equal(metadata.nested.authorization, '[redacted]');
  assert.equal(metadata.nested.refresh_token, '[redacted]');
  assert.equal(metadata.nested.note, 'allowed');

  const serialized = JSON.stringify(metadata);
  assert.ok(!serialized.includes('SuperSecret'));
  assert.ok(!serialized.includes('topsecret'));
});

test('does not expose hashes or tokens in user-facing responses', async () => {
  const me = await adminClient.get('/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.body.data.user.password_hash, undefined);
  assert.equal(me.body.data.user.token_version, undefined);

  const login = await createClient().post('/auth/login', {
    email: 'security.admin@example.com',
    password: 'Wr0ng!Str0ng#Pass'
  });
  assert.equal(login.status, 401);
  assert.ok(!login.text.includes('password_hash'));
  assert.equal(login.body.data, undefined);
});

test('does not allow unauthenticated or unprivileged access to admin resources', async () => {
  const anonymous = createClient();
  assert.equal((await anonymous.get('/users')).status, 401);
  assert.equal((await anonymous.get('/audit-logs')).status, 401);
  assert.equal((await anonymous.get('/settings')).status, 401);
  assert.equal((await userClient.get('/audit-logs')).status, 403);
  assert.equal((await userClient.patch(`/users/${adminUser.id}/status`, { status: 'INACTIVE' })).status, 403);
});
