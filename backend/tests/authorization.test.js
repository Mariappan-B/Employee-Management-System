import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  USER_PASSWORD,
  createAdminClient,
  createClient,
  createEmployeeDirect,
  createUserDirect,
  employeePayload,
  login,
  loginOrThrow,
  pool,
  resetTestData,
  startServer,
  stopServer
} from './helpers.js';
import { assertActiveAdminRemains } from '../src/services/user.service.js';

let admin1;
let admin2;
let adminClient;
let admin2Client;
let user1;
let user2;
let userClient;
let ownEmployee;
let otherEmployee;
let unlinkedEmployee;

before(async () => {
  await startServer();
});

after(async () => {
  await stopServer();
});

beforeEach(async () => {
  await resetTestData();

  const firstAdmin = await createAdminClient('admin.one@example.com');
  admin1 = firstAdmin.user;
  adminClient = firstAdmin.client;

  const secondAdmin = await createAdminClient('admin.two@example.com');
  admin2 = secondAdmin.user;
  admin2Client = secondAdmin.client;

  user1 = await createUserDirect({
    name: 'User One',
    email: 'user.one@example.com',
    password: USER_PASSWORD
  });
  userClient = createClient();
  await loginOrThrow(userClient, 'user.one@example.com', USER_PASSWORD);

  user2 = await createUserDirect({
    name: 'User Two',
    email: 'user.two@example.com',
    password: USER_PASSWORD
  });

  ownEmployee = await createEmployeeDirect({
    firstName: 'Own',
    lastName: 'Record',
    email: 'own.record@example.com',
    userId: user1.id
  });
  otherEmployee = await createEmployeeDirect({
    firstName: 'Other',
    lastName: 'Record',
    email: 'other.record@example.com',
    userId: user2.id
  });
  unlinkedEmployee = await createEmployeeDirect({
    firstName: 'Unlinked',
    lastName: 'Person',
    email: 'unlinked.person@example.com'
  });
});

test('ADMIN can access administrative APIs and manage employees', async () => {
  const users = await adminClient.get('/users');
  assert.equal(users.status, 200);
  assert.ok(users.body.data.users.length >= 4);

  const filtered = await adminClient.get('/users?role=ADMIN&status=ACTIVE&search=Admin');
  assert.equal(filtered.status, 200);
  assert.equal(filtered.body.data.users.length, 2);

  const auditLogs = await adminClient.get('/audit-logs');
  assert.equal(auditLogs.status, 200);
  assert.ok(auditLogs.body.data.logs.length > 0);

  const settings = await adminClient.get('/settings');
  assert.equal(settings.status, 200);
  assert.equal(settings.body.data.settings.employeeVisibility, 'own');

  const dashboard = await adminClient.get('/dashboard/stats');
  assert.equal(dashboard.status, 200);
  assert.equal(dashboard.body.data.scope, 'admin');
  assert.equal(dashboard.body.data.users.total, 4);
  assert.equal(dashboard.body.data.employees.total, 3);
  assert.ok(Array.isArray(dashboard.body.data.recentActivities));

  const created = await adminClient.post(
    '/employees',
    employeePayload({ email: 'created.by.admin@example.com' })
  );
  assert.equal(created.status, 201);
  assert.equal(created.body.data.employee.email, 'created.by.admin@example.com');

  const updated = await adminClient.put(
    `/employees/${created.body.data.employee.id}`,
    employeePayload({
      email: 'created.by.admin@example.com',
      first_name: 'Updated',
      salary: 70000
    })
  );
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.employee.first_name, 'Updated');

  const deleted = await adminClient.del(`/employees/${created.body.data.employee.id}`);
  assert.equal(deleted.status, 200);

  const missing = await adminClient.get(`/employees/${created.body.data.employee.id}`);
  assert.equal(missing.status, 404);
});

test('USER cannot access admin APIs or mutate employees', async () => {
  const users = await userClient.get('/users');
  assert.equal(users.status, 403);
  assert.equal(users.body.code, 'FORBIDDEN');

  assert.equal((await userClient.get('/audit-logs')).status, 403);
  assert.equal((await userClient.get('/settings')).status, 403);
  assert.equal((await userClient.get(`/users/${user1.id}`)).status, 403);

  const created = await userClient.post(
    '/employees',
    employeePayload({ email: 'user.created@example.com' })
  );
  assert.equal(created.status, 403);

  const updated = await userClient.put(
    `/employees/${ownEmployee.id}`,
    employeePayload({ email: ownEmployee.email })
  );
  assert.equal(updated.status, 403);

  const deleted = await userClient.del(`/employees/${ownEmployee.id}`);
  assert.equal(deleted.status, 403);

  // The role-aware dashboard remains available to regular users.
  const dashboard = await userClient.get('/dashboard/stats');
  assert.equal(dashboard.status, 200);
  assert.equal(dashboard.body.data.scope, 'user');
  assert.equal(dashboard.body.data.permissions.isAdmin, false);
});

test('unauthenticated users cannot reach protected APIs', async () => {
  const anonymous = createClient();

  assert.equal((await anonymous.get('/employees')).status, 401);
  assert.equal((await anonymous.get('/dashboard/stats')).status, 401);
  assert.equal((await anonymous.get('/users')).status, 401);
  assert.equal((await anonymous.get('/profile')).status, 401);

  const createAttempt = await anonymous.post('/employees', employeePayload());
  assert.equal(createAttempt.status, 401);
});

test('USER cannot elevate their own role or change protected profile fields', async () => {
  const roleChange = await userClient.patch(`/users/${user1.id}/role`, { role: 'ADMIN' });
  assert.equal(roleChange.status, 403);

  const statusChange = await userClient.patch(`/users/${user1.id}/status`, { status: 'INACTIVE' });
  assert.equal(statusChange.status, 403);

  const profile = await userClient.patch('/profile', {
    name: 'Renamed User',
    role: 'ADMIN',
    status: 'ACTIVE',
    email: 'attacker@example.com'
  });
  assert.equal(profile.status, 200);
  assert.equal(profile.body.data.user.name, 'Renamed User');

  const [rows] = await pool.execute('SELECT name, role, status, email FROM users WHERE id = ?', [
    user1.id
  ]);
  assert.equal(rows[0].name, 'Renamed User');
  assert.equal(rows[0].role, 'USER');
  assert.equal(rows[0].status, 'ACTIVE');
  assert.equal(rows[0].email, 'user.one@example.com');
});

test('ADMIN cannot change their own role or deactivate their own account', async () => {
  const demote = await adminClient.patch(`/users/${admin1.id}/role`, { role: 'USER' });
  assert.equal(demote.status, 403);
  assert.equal(demote.body.code, 'SELF_PRIVILEGE_CHANGE');

  const deactivate = await adminClient.patch(`/users/${admin1.id}/status`, { status: 'INACTIVE' });
  assert.equal(deactivate.status, 403);
  assert.equal(deactivate.body.code, 'SELF_PRIVILEGE_CHANGE');
});

test('USER cannot deactivate or modify an administrator', async () => {
  const deactivate = await userClient.patch(`/users/${admin1.id}/status`, {
    status: 'INACTIVE'
  });
  assert.equal(deactivate.status, 403);

  const roleChange = await userClient.patch(`/users/${admin1.id}/role`, { role: 'USER' });
  assert.equal(roleChange.status, 403);
});

test('at least one active administrator always remains', async () => {
  const deactivated = await adminClient.patch(`/users/${admin2.id}/status`, { status: 'INACTIVE' });
  assert.equal(deactivated.status, 200);

  const [rows] = await pool.execute(
    "SELECT COUNT(*) AS total FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE'"
  );
  assert.equal(Number(rows[0].total), 1);

  // The remaining administrator cannot lock themselves out.
  const selfDeactivate = await adminClient.patch(`/users/${admin1.id}/status`, {
    status: 'INACTIVE'
  });
  assert.equal(selfDeactivate.status, 403);

  // The promoted administrator's existing session is rejected immediately.
  const staleSession = await admin2Client.get('/auth/me');
  assert.equal(staleSession.status, 403);
  assert.equal(staleSession.body.code, 'ACCOUNT_INACTIVE');

  // The transaction-level guard (used when deleting/altering accounts in
  // future flows) also refuses to remove the final active administrator.
  assert.throws(
    () =>
      assertActiveAdminRemains(
        [{ id: admin1.id }],
        { id: admin1.id, role: 'ADMIN', status: 'ACTIVE' },
        'USER',
        'ACTIVE'
      ),
    error => error.code === 'LAST_ACTIVE_ADMIN'
  );
});

test('USER only sees employee records permitted by the system', async () => {
  const list = await userClient.get('/employees');
  assert.equal(list.status, 200);
  assert.equal(list.body.data.access.restricted, true);
  assert.equal(list.body.data.pagination.total, 1);
  assert.equal(list.body.data.employees[0].id, ownEmployee.id);

  const own = await userClient.get(`/employees/${ownEmployee.id}`);
  assert.equal(own.status, 200);

  const other = await userClient.get(`/employees/${otherEmployee.id}`);
  assert.equal(other.status, 404, 'unauthorised records must not be distinguishable');

  const unlinked = await userClient.get(`/employees/${unlinkedEmployee.id}`);
  assert.equal(unlinked.status, 404);

  const search = await userClient.get('/employees?search=Other');
  assert.equal(search.status, 200);
  assert.equal(search.body.data.pagination.total, 0);
});

test('ADMIN can widen employee visibility to read-only for all users', async () => {
  const setting = await adminClient.put('/settings', { employeeVisibility: 'all' });
  assert.equal(setting.status, 200);
  assert.equal(setting.body.data.settings.employeeVisibility, 'all');

  const list = await userClient.get('/employees');
  assert.equal(list.status, 200);
  assert.equal(list.body.data.access.restricted, false);
  assert.equal(list.body.data.pagination.total, 3);

  const other = await userClient.get(`/employees/${otherEmployee.id}`);
  assert.equal(other.status, 200);

  // Read-only: widening visibility never grants mutation rights.
  const mutation = await userClient.put(
    `/employees/${otherEmployee.id}`,
    employeePayload({ email: otherEmployee.email })
  );
  assert.equal(mutation.status, 403);

  const dashboard = await userClient.get('/dashboard/stats');
  assert.equal(dashboard.status, 200);
  assert.equal(dashboard.body.data.permissions.canReadAllEmployees, true);
  assert.equal(dashboard.body.data.permissions.canManageEmployees, false);
});

test('USER can view and edit only their own profile', async () => {
  const profile = await userClient.get('/profile');
  assert.equal(profile.status, 200);
  assert.equal(profile.body.data.user.id, user1.id);
  assert.equal(profile.body.data.employee.id, ownEmployee.id);
  assert.equal(profile.body.data.permissions.canManageUsers, false);

  const other = await userClient.get(`/users/${user2.id}`);
  assert.equal(other.status, 403);
});

test('ADMIN can create, search, filter, update and deactivate users', async () => {
  const created = await adminClient.post('/users', {
    name: 'Managed Person',
    email: 'managed.person@example.com',
    password: 'Man4ged!Str0ng#Pass',
    role: 'USER',
    status: 'ACTIVE'
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.user.role, 'USER');

  const managed = created.body.data.user;

  const [stored] = await pool.execute('SELECT password_hash, role FROM users WHERE id = ?', [
    managed.id
  ]);
  assert.match(stored[0].password_hash, /^\$2[aby]\$04\$/);
  assert.equal(stored[0].role, 'USER');

  const duplicate = await adminClient.post('/users', {
    name: 'Duplicate',
    email: 'managed.person@example.com',
    password: 'Man4ged!Str0ng#Pass',
    role: 'USER'
  });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.code, 'EMAIL_IN_USE');

  const invalidRole = await adminClient.post('/users', {
    name: 'Invalid Role',
    email: 'invalid.role@example.com',
    password: 'Man4ged!Str0ng#Pass',
    role: 'SUPERADMIN'
  });
  assert.equal(invalidRole.status, 400);

  const search = await adminClient.get('/users?search=Managed&role=USER&status=ACTIVE');
  assert.equal(search.status, 200);
  assert.equal(search.body.data.users.length, 1);
  assert.equal(search.body.data.users[0].id, managed.id);

  const updated = await adminClient.patch(`/users/${managed.id}`, {
    name: 'Managed Renamed',
    email: 'managed.renamed@example.com'
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.user.name, 'Managed Renamed');

  const roleChange = await adminClient.patch(`/users/${managed.id}/role`, { role: 'ADMIN' });
  assert.equal(roleChange.status, 200);
  assert.equal(roleChange.body.data.user.role, 'ADMIN');

  const deactivated = await adminClient.patch(`/users/${managed.id}/status`, {
    status: 'INACTIVE'
  });
  assert.equal(deactivated.status, 200);
  assert.equal(deactivated.body.data.user.status, 'INACTIVE');

  const inactiveLogin = await login(
    createClient(),
    'managed.renamed@example.com',
    'Man4ged!Str0ng#Pass'
  );
  assert.equal(inactiveLogin.status, 403);

  const reset = await adminClient.post(`/users/${managed.id}/password-reset`, {
    newPassword: 'Res3t!Str0ng#Pass'
  });
  assert.equal(reset.status, 200);

  const reactivate = await adminClient.patch(`/users/${managed.id}/status`, { status: 'ACTIVE' });
  assert.equal(reactivate.status, 200);

  const resetLogin = await login(
    createClient(),
    'managed.renamed@example.com',
    'Res3t!Str0ng#Pass'
  );
  assert.equal(resetLogin.status, 200);

  const missing = await adminClient.get('/users/999999');
  assert.equal(missing.status, 404);
});

test('admin actions are written to the audit log without sensitive values', async () => {
  await adminClient.post('/users', {
    name: 'Audited Person',
    email: 'audited.person@example.com',
    password: 'Aud1ted!Str0ng#Pass',
    role: 'USER'
  });

  const logs = await adminClient.get('/audit-logs?action=user.created');
  assert.equal(logs.status, 200);
  assert.ok(logs.body.data.logs.length >= 1);

  const entry = logs.body.data.logs[0];
  assert.equal(entry.action, 'user.created');
  assert.equal(entry.actor.id, admin1.id);
  const serialized = JSON.stringify(entry);
  assert.ok(!serialized.includes('Aud1ted!Str0ng#Pass'));
  assert.ok(!serialized.includes('password_hash'));
});

test('audit logs are paginated and filterable by actor', async () => {
  await adminClient.post('/users', {
    name: 'Action Sample',
    email: 'action.sample@example.com',
    password: 'Act1on!Str0ng#Pass',
    role: 'USER'
  });

  const byActor = await adminClient.get(`/audit-logs?actorId=${admin1.id}&limit=5`);
  assert.equal(byActor.status, 200);
  assert.ok(byActor.body.data.logs.every(log => log.actor && log.actor.id === admin1.id));
  assert.equal(byActor.body.data.pagination.limit, 5);

  const actions = await adminClient.get('/audit-logs/actions');
  assert.equal(actions.status, 200);
  assert.ok(actions.body.data.actions.includes('auth.login.success'));
  assert.ok(actions.body.data.actions.includes('user.created'));
});
