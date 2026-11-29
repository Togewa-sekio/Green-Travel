import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { openDb } from '../../server/db.js';
import { createApp } from '../../server/app.js';

// Only the test harness knows about SQLite. Cases interact through HTTP and
// check public responses; they do not use database queries or domain helpers.
export async function blackboxFixture(t) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-24T04:00:00Z') });
  const db = openDb(':memory:', false);
  t.after(() => db.close());
  const app = createApp(db);
  const user = request.agent(app);
  await user
    .post('/api/auth/register')
    .send({
      username: 'blackbox_user',
      name: '黑盒测试用户',
      password: 'TestOnly2026!',
    })
    .expect(201);
  return { user, guest: request(app), other: request.agent(app) };
}

export function submit(user, path, body = {}, key = randomUUID()) {
  return user.post(path).set('Idempotency-Key', key).send(body);
}

export function journey(overrides = {}) {
  return {
    mode: 'ebike',
    km: 5,
    startedAt: '2026-11-23T08:00',
    endedAt: '2026-11-23T08:30',
    ...overrides,
  };
}

export async function publicState(user) {
  return (await user.get('/api/state').expect(200)).body;
}

export function assertUnchanged(before, after) {
  for (const key of ['user', 'trips', 'ledger', 'orders', 'products', 'checkins', 'posts']) {
    assert.deepEqual(after[key], before[key], `${key} should remain unchanged`);
  }
}
