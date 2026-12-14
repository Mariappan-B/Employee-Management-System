import './env-low-login-limit.js';
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createClient,
  login,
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

test('blocks login brute-force attempts with HTTP 429 and Retry-After', async () => {
  const client = createClient();

  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const response = await login(client, 'spray.target@example.com', `Bad!Pass${attempt}#2026`);
    assert.equal(response.status, 401, `attempt ${attempt} should reach the credential check`);
    assert.equal(response.headers.get('x-ratelimit-limit'), '5');
  }

  const blocked = await login(client, 'spray.target@example.com', 'Bad!Pass6#2026');
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.code, 'RATE_LIMITED');
  assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
  assert.equal(blocked.headers.get('x-ratelimit-remaining'), '0');
});

test('rate limits are scoped per account identifier', async () => {
  const client = createClient();

  for (let attempt = 1; attempt <= 5; attempt += 1) {
    await login(client, 'first.target@example.com', 'Bad!Password#2026');
  }
  const firstBlocked = await login(client, 'first.target@example.com', 'Bad!Password#2026');
  assert.equal(firstBlocked.status, 429);

  const otherAccount = await login(client, 'second.target@example.com', 'Bad!Password#2026');
  assert.equal(otherAccount.status, 401, 'a different account must not inherit the block');
});
