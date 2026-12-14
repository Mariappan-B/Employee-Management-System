import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import {
  PASSWORD,
  USER_PASSWORD,
  createAdminClient,
  createClient,
  createEmployeeDirect,
  createUserDirect,
  env,
  login,
  loginOrThrow,
  pool,
  resetTestData,
  startServer,
  stopServer
} from './helpers.js';

before(async () => {
  await startServer();
});

after(async () => {
  await stopServer();
});

beforeEach(async () => {
  await resetTestData();
});

const NEW_PASSWORD = 'N3w!Str0ng#Pass2026';
const CHANGED_PASSWORD = 'Ch4nged!Str0ng#Pass26';

function registerPayload(overrides = {}) {
  return {
    name: 'New Person',
    email: 'new.person@example.com',
    password: 'Str0ng!Passw0rd#26',
    ...overrides
  };
}

test('registers a USER account, hashes the password and sets an HttpOnly cookie', async () => {
  const client = createClient();
  const response = await client.post('/auth/register', registerPayload());

  assert.equal(response.status, 201);
  assert.equal(response.body.success, true);
  assert.equal(response.body.data.user.role, 'USER');
  assert.equal(response.body.data.user.status, 'ACTIVE');
  assert.equal(response.body.data.user.password, undefined);
  assert.equal(response.body.data.user.password_hash, undefined);

  const setCookie = response.getSetCookie().join('\n');
  assert.match(setCookie, /ems_token=/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);

  const [rows] = await pool.execute('SELECT password_hash, role FROM users WHERE email = ?', [
    'new.person@example.com'
  ]);
  assert.match(rows[0].password_hash, /^\$2[aby]\$04\$/);
  assert.notEqual(rows[0].password_hash, 'Str0ng!Passw0rd#26');
  assert.equal(await bcrypt.compare('Str0ng!Passw0rd#26', rows[0].password_hash), true);
  assert.equal(rows[0].role, 'USER');
});

test('rejects duplicate emails including different casing', async () => {
  const client = createClient();
  await createUserDirect({ email: 'duplicate@example.com' });

  const response = await client.post(
    '/auth/register',
    registerPayload({ email: 'DUPLICATE@example.com' })
  );

  assert.equal(response.status, 409);
  assert.equal(response.body.code, 'EMAIL_IN_USE');
});

test('rejects weak passwords', async () => {
  const client = createClient();
  const response = await client.post(
    '/auth/register',
    registerPayload({ password: 'password123' })
  );

  assert.equal(response.status, 400);
  assert.equal(response.body.code, 'VALIDATION_ERROR');
  assert.ok(response.body.errors.some(error => error.field === 'password'));
});

test('ignores attempted role/status injection during public registration', async () => {
  const client = createClient();
  const response = await client.post(
    '/auth/register',
    registerPayload({ role: 'ADMIN', status: 'ACTIVE', email: 'escalate@example.com' })
  );

  assert.equal(response.status, 201);
  assert.equal(response.body.data.user.role, 'USER');

  const [rows] = await pool.execute('SELECT role, status FROM users WHERE email = ?', [
    'escalate@example.com'
  ]);
  assert.equal(rows[0].role, 'USER');
  assert.equal(rows[0].status, 'ACTIVE');
});

test('logs in with valid credentials and records the login time plus audit entry', async () => {
  await createUserDirect({ email: 'login.ok@example.com', password: PASSWORD });
  const client = createClient();

  const response = await login(client, 'login.ok@example.com', PASSWORD);

  assert.equal(response.status, 200);
  assert.equal(response.body.data.user.email, 'login.ok@example.com');
  assert.ok(response.getSetCookie().some(header => header.startsWith('ems_token=')));

  const [users] = await pool.execute(
    'SELECT last_login_at, failed_login_attempts FROM users WHERE email = ?',
    ['login.ok@example.com']
  );
  assert.ok(users[0].last_login_at);
  assert.equal(users[0].failed_login_attempts, 0);

  const [logs] = await pool.execute(
    "SELECT action, metadata FROM audit_logs WHERE action = 'auth.login.success'"
  );
  assert.equal(logs.length, 1);
  assert.ok(!JSON.stringify(logs[0].metadata).includes(PASSWORD));
});

test('rejects invalid credentials with a generic message and audits the attempt', async () => {
  await createUserDirect({ email: 'login.bad@example.com', password: PASSWORD });
  const client = createClient();

  const response = await login(client, 'login.bad@example.com', 'Wrong!Password#123');

  assert.equal(response.status, 401);
  assert.equal(response.body.message, 'Invalid email or password.');
  assert.equal(response.getSetCookie().length, 0);

  const [logs] = await pool.execute(
    "SELECT action, metadata FROM audit_logs WHERE action = 'auth.login.failed'"
  );
  assert.equal(logs.length, 1);
  assert.ok(!JSON.stringify(logs[0].metadata).includes('Wrong!Password#123'));
});

test('rejects unknown accounts without revealing them', async () => {
  const client = createClient();
  const response = await login(client, 'nobody@example.com', PASSWORD);

  assert.equal(response.status, 401);
  assert.equal(response.body.message, 'Invalid email or password.');
});

test('rejects an inactive account', async () => {
  await createUserDirect({
    email: 'inactive@example.com',
    password: PASSWORD,
    status: 'INACTIVE'
  });
  const client = createClient();

  const response = await login(client, 'inactive@example.com', PASSWORD);

  assert.equal(response.status, 403);
  assert.equal(response.body.code, 'ACCOUNT_INACTIVE');
  assert.equal(response.getSetCookie().length, 0);
});

test('rejects a locked account', async () => {
  await createUserDirect({
    email: 'locked@example.com',
    password: PASSWORD,
    status: 'LOCKED'
  });
  const client = createClient();

  const response = await login(client, 'locked@example.com', PASSWORD);

  assert.equal(response.status, 403);
  assert.equal(response.body.code, 'ACCOUNT_LOCKED');
});

test('locks an account after repeated failed attempts', async () => {
  await createUserDirect({ email: 'bruteforce@example.com', password: PASSWORD });
  const client = createClient();

  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const response = await login(client, 'bruteforce@example.com', `Wrong!Pass${attempt}#2026`);
    assert.equal(response.status, 401, `attempt ${attempt} should be rejected`);
  }

  const locked = await login(client, 'bruteforce@example.com', PASSWORD);
  assert.equal(locked.status, 423);
  assert.equal(locked.body.code, 'ACCOUNT_TEMPORARILY_LOCKED');

  const [rows] = await pool.execute(
    'SELECT failed_login_attempts, locked_until FROM users WHERE email = ?',
    ['bruteforce@example.com']
  );
  assert.ok(Number(rows[0].failed_login_attempts) >= 5);
  assert.ok(rows[0].locked_until);
});

test('allows login again once a temporary lock has expired', async () => {
  const user = await createUserDirect({ email: 'unlock@example.com', password: PASSWORD });
  await pool.execute(
    'UPDATE users SET failed_login_attempts = 5, locked_until = DATE_SUB(NOW(), INTERVAL 1 MINUTE) WHERE id = ?',
    [user.id]
  );
  const client = createClient();

  const response = await login(client, 'unlock@example.com', PASSWORD);

  assert.equal(response.status, 200);
  const [rows] = await pool.execute(
    'SELECT failed_login_attempts, locked_until FROM users WHERE id = ?',
    [user.id]
  );
  assert.equal(Number(rows[0].failed_login_attempts), 0);
  assert.equal(rows[0].locked_until, null);
});

test('logs out by clearing the auth cookie and blocking further access', async () => {
  await createUserDirect({ email: 'logout@example.com', password: PASSWORD });
  const client = createClient();
  await loginOrThrow(client, 'logout@example.com', PASSWORD);

  const before = await client.get('/auth/me');
  assert.equal(before.status, 200);

  const logout = await client.post('/auth/logout');
  assert.equal(logout.status, 200);
  assert.match(logout.getSetCookie().join('\n'), /ems_token=;/);

  const afterLogout = await client.get('/auth/me');
  assert.equal(afterLogout.status, 401);

  const [logs] = await pool.execute("SELECT action FROM audit_logs WHERE action = 'auth.logout'");
  assert.equal(logs.length, 1);
});

test('rejects missing, expired and tampered tokens', async () => {
  const user = await createUserDirect({ email: 'tokens@example.com', password: PASSWORD });
  const client = createClient();

  const missing = await client.get('/auth/me');
  assert.equal(missing.status, 401);

  const expired = jwt.sign(
    { role: 'USER', tv: 0 },
    env.jwt.secret,
    {
      algorithm: 'HS256',
      subject: String(user.id),
      issuer: env.jwt.issuer,
      audience: env.jwt.audience,
      expiresIn: -60
    }
  );
  client.setCookie(env.cookie.name, expired);
  const expiredResponse = await client.get('/auth/me');
  assert.equal(expiredResponse.status, 401);
  assert.equal(expiredResponse.body.code, 'SESSION_EXPIRED');

  client.setCookie(env.cookie.name, `${expired}tampered`);
  const tampered = await client.get('/auth/me');
  assert.equal(tampered.status, 401);
});

test('rejects tokens issued before a token_version bump', async () => {
  const user = await createUserDirect({ email: 'version@example.com', password: PASSWORD });
  const stale = jwt.sign(
    { role: 'USER', tv: 0 },
    env.jwt.secret,
    {
      algorithm: 'HS256',
      subject: String(user.id),
      issuer: env.jwt.issuer,
      audience: env.jwt.audience,
      expiresIn: '1h'
    }
  );
  await pool.execute('UPDATE users SET token_version = token_version + 1 WHERE id = ?', [user.id]);

  const client = createClient();
  client.setCookie(env.cookie.name, stale);
  const response = await client.get('/auth/me');

  assert.equal(response.status, 401);
  assert.equal(response.body.code, 'SESSION_EXPIRED');
});

test('changes the password only with the correct current password and invalidates old sessions', async () => {
  await createUserDirect({ email: 'change@example.com', password: PASSWORD });
  const client = createClient();
  await loginOrThrow(client, 'change@example.com', PASSWORD);
  const oldToken = client.getCookie(env.cookie.name);

  const wrong = await client.post('/profile/password', {
    currentPassword: 'Not!ThePassword#1',
    newPassword: CHANGED_PASSWORD
  });
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.code, 'INVALID_CURRENT_PASSWORD');

  const changed = await client.post('/profile/password', {
    currentPassword: PASSWORD,
    newPassword: CHANGED_PASSWORD
  });
  assert.equal(changed.status, 200);

  const stillSignedIn = await client.get('/auth/me');
  assert.equal(stillSignedIn.status, 200);

  const staleClient = createClient();
  staleClient.setCookie(env.cookie.name, oldToken);
  const staleResponse = await staleClient.get('/auth/me');
  assert.equal(staleResponse.status, 401);

  const oldPasswordLogin = await login(createClient(), 'change@example.com', PASSWORD);
  assert.equal(oldPasswordLogin.status, 401);

  const newPasswordLogin = await login(createClient(), 'change@example.com', CHANGED_PASSWORD);
  assert.equal(newPasswordLogin.status, 200);
});

test('completes the password reset workflow with a single-use token', async () => {
  await createUserDirect({ email: 'reset@example.com', password: PASSWORD, name: 'Reset Person' });
  const client = createClient();

  const requested = await client.post('/auth/forgot-password', { email: 'reset@example.com' });
  assert.equal(requested.status, 200);
  assert.ok(requested.body.data.resetToken, 'test environment should expose the reset token');

  const token = requested.body.data.resetToken;
  const reset = await client.post('/auth/reset-password', {
    token,
    newPassword: NEW_PASSWORD
  });
  assert.equal(reset.status, 200);

  const reused = await client.post('/auth/reset-password', {
    token,
    newPassword: 'An0ther!Str0ng#Pass'
  });
  assert.equal(reused.status, 400);
  assert.equal(reused.body.code, 'INVALID_RESET_TOKEN');

  const oldLogin = await login(createClient(), 'reset@example.com', PASSWORD);
  assert.equal(oldLogin.status, 401);

  const newLogin = await login(createClient(), 'reset@example.com', NEW_PASSWORD);
  assert.equal(newLogin.status, 200);

  const [logs] = await pool.execute(
    "SELECT action FROM audit_logs WHERE action IN ('auth.password_reset.requested','auth.password_reset.completed')"
  );
  assert.equal(logs.length, 2);
});

test('does not reveal whether an email exists in the forgot-password flow', async () => {
  const client = createClient();
  const unknown = await client.post('/auth/forgot-password', { email: 'unknown@example.com' });

  assert.equal(unknown.status, 200);
  assert.equal(unknown.body.data.resetToken, undefined);

  await createUserDirect({ email: 'known@example.com', password: PASSWORD });
  const known = await client.post('/auth/forgot-password', { email: 'known@example.com' });
  assert.equal(known.status, 200);
  assert.equal(known.body.message, unknown.body.message);
});

test('rejects public registration when an administrator disables it', async () => {
  await pool.execute(
    "UPDATE system_settings SET setting_value = 'false' WHERE setting_key = 'registration_enabled'"
  );
  const client = createClient();

  const response = await client.post('/auth/register', registerPayload({ email: 'closed@example.com' }));

  assert.equal(response.status, 403);
  assert.equal(response.body.code, 'REGISTRATION_DISABLED');
});

test('returns the authenticated user with role and status from /auth/me', async () => {
  await createUserDirect({
    email: 'me@example.com',
    password: USER_PASSWORD,
    role: 'ADMIN',
    name: 'Me Admin'
  });
  const client = createClient();
  await loginOrThrow(client, 'me@example.com', USER_PASSWORD);

  const response = await client.get('/auth/me');

  assert.equal(response.status, 200);
  assert.equal(response.body.data.user.email, 'me@example.com');
  assert.equal(response.body.data.user.role, 'ADMIN');
  assert.equal(response.body.data.user.status, 'ACTIVE');
  assert.equal(response.body.data.user.password_hash, undefined);
  assert.ok(response.body.data.user.lastLoginAt);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('requires a valid CSRF token for state-changing auth requests', async () => {
  const client = createClient();
  await client.getCsrf();

  const response = await client.post(
    '/auth/register',
    registerPayload({ email: 'no.csrf@example.com' }),
    { includeCsrf: false }
  );

  assert.equal(response.status, 403);
  assert.equal(response.body.code, 'CSRF_INVALID');
});
