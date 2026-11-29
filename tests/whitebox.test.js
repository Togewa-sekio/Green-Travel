import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { createApp } from '../server/app.js';
import { openDb, transaction, addPoints } from '../server/db.js';
import {
  estimate,
  parseTripTime,
  day,
  shiftDay,
  weekStart,
  attendancePeriods,
} from '../server/domain.js';

function database(t) {
  const db = openDb(':memory:', false);
  t.after(() => db.close());
  return db;
}

async function fixture(t) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-24T04:00:00Z') });
  const db = database(t);
  const app = createApp(db);
  const user = request.agent(app);
  await user
    .post('/api/auth/register')
    .send({
      username: 'whitebox_user',
      name: '白盒测试用户',
      password: 'TestOnly2026!',
    })
    .expect(201);
  return { db, user, app };
}

const body = {
  mode: 'ebike',
  km: 5,
  startedAt: '2026-11-23T08:00',
  endedAt: '2026-11-23T08:30',
};
const post = (user, path, value = {}, key = randomUUID()) =>
  user.post(path).set('Idempotency-Key', key).send(value);

test('WB01: estimate guard exercises each short-circuit operand and the valid path', () => {
  for (const args of [
    ['unknown', 5], // !rule
    ['ebike', NaN],
    ['ebike', Infinity],
    ['ebike', '5'], // !isFinite(km)
    ['ebike', 0],
    ['ebike', -0.01], // km <= 0
    ['ebike', 200.01], // km > 200
  ])
    assert.throws(() => estimate(...args), /无效的出行参数/);
  assert.deepEqual(estimate('ebike', 0.01), { grams: 2, points: 0 });
  assert.deepEqual(estimate('ebike', 0.06), { grams: 10, points: 1 });
  assert.deepEqual(estimate('ebike', 200), { grams: 33000, points: 3300 });
});

test('WB02: timestamp parser covers type, format, invalid Date, rollover and valid returns', () => {
  for (const value of [
    undefined,
    null,
    42,
    '',
    '2026-11-23',
    '2026-11-23T08:00:00',
    '2026-13-01T08:00',
    '2026-11-23T08:60', // non-finite parsed date
    '2026-02-29T08:00',
    '2026-04-31T08:00',
    '2026-11-23T24:00', // normalized date differs
  ])
    assert.ok(Number.isNaN(parseTripTime(value)), String(value));
  assert.equal(parseTripTime('2024-02-29T00:00'), Date.parse('2024-02-28T16:00:00Z'));
  assert.equal(parseTripTime('2026-11-24T12:00'), Date.parse('2026-11-24T04:00:00Z'));
});

test('WB03: Shanghai day defaults, midnight rollover and Monday/Sunday week paths', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-23T16:00:00Z') });
  assert.equal(day(), '2026-11-24');
  assert.equal(day(-1), '2026-11-23');
  assert.equal(day(0, new Date('2026-11-23T15:59:59Z')), '2026-11-23');
  assert.equal(weekStart(), '2026-11-23');
  assert.equal(weekStart('2026-11-23'), '2026-11-23');
  assert.equal(weekStart('2026-11-29'), '2026-11-23');
  assert.equal(shiftDay('2024-03-01', -1), '2024-02-29');
  assert.deepEqual(attendancePeriods(), attendancePeriods('2026-11-24'));
});

for (const [today, weeklyStart, weeklyEnd, monthlyStart, monthlyEnd] of [
  ['2026-11-30', '2026-11-16', '2026-11-22', '2026-10-01', '2026-10-31'],
  ['2026-12-01', '2026-11-16', '2026-11-22', '2026-10-01', '2026-10-31'],
  ['2026-12-07', '2026-11-23', '2026-11-29', '2026-10-01', '2026-10-31'],
  ['2026-12-08', '2026-11-23', '2026-11-29', '2026-11-01', '2026-11-30'],
  ['2024-03-07', '2024-02-19', '2024-02-25', '2024-01-01', '2024-01-31'],
  ['2024-03-08', '2024-02-19', '2024-02-25', '2024-02-01', '2024-02-29'],
  ['2027-01-08', '2026-12-21', '2026-12-27', '2026-12-01', '2026-12-31'],
]) {
  test(`WB04-${today}: attendance cutoff selects the correct ternary branches`, () => {
    assert.deepEqual(attendancePeriods(today), [
      { kind: 'weekly', start: weeklyStart, end: weeklyEnd, reward: 20 },
      { kind: 'monthly', start: monthlyStart, end: monthlyEnd, reward: 100 },
    ]);
  });
}

test('WB05: transaction commits the returned value; a failed multi-write rolls back everything', (t) => {
  const db = database(t);
  db.prepare('INSERT INTO users(username,name,password,created) VALUES(?,?,?,?)').run(
    'transaction_user',
    '事务用户',
    'unused-test-value',
    '2026-11-24T04:00:00Z',
  );
  const result = transaction(db, () => {
    addPoints(db, 1, 82, 'travel', '提交成功');
    return { saved: true };
  });
  assert.deepEqual(result, { saved: true });
  const failure = new Error('injected failure after two writes');
  assert.throws(
    () =>
      transaction(db, () => {
        addPoints(db, 1, -40, 'redeem', '应回滚扣分');
        db.prepare('UPDATE users SET grams=825 WHERE id=1').run();
        throw failure;
      }),
    (error) => error === failure,
  );
  assert.deepEqual(
    { ...db.prepare('SELECT points,grams FROM users WHERE id=1').get() },
    { points: 82, grams: 0 },
  );
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM ledger').get().n, 1);
  transaction(db, () => addPoints(db, 1, -40, 'redeem', '回滚后仍可提交'));
  assert.equal(db.prepare('SELECT points FROM users WHERE id=1').get().points, 42);
});

test('WB06: idempotency fresh/replay/body-conflict/route-conflict and invalid key paths', async (t) => {
  const { user, db } = await fixture(t);
  for (const key of ['', 'short', 'invalid:key', 'a'.repeat(101)]) {
    await user.post('/api/trips').set('Idempotency-Key', key).send(body).expect(400);
  }
  const key = randomUUID();
  const first = (await post(user, '/api/trips', body, key).expect(200)).body;
  assert.deepEqual((await post(user, '/api/trips', body, key).expect(200)).body, first);
  await post(user, '/api/trips', { ...body, km: 6 }, key).expect(409);
  await post(user, '/api/checkin', {}, key).expect(409);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM requests').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM trips').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM checkins').get().n, 0);
  assert.equal(db.prepare('SELECT points FROM users WHERE id=1').get().points, 82);
});

test('WB07: ledger failure rolls back trip, carbon, points and retry cache together', async (t) => {
  const { user, db } = await fixture(t);
  t.mock.method(console, 'error', () => {});
  db.exec(
    "CREATE TRIGGER fail_ledger BEFORE INSERT ON ledger BEGIN SELECT RAISE(ABORT, 'injected ledger failure'); END",
  );
  const key = randomUUID();
  const failure = await post(user, '/api/trips', body, key).expect(500);
  assert.equal(failure.body.error, '服务器处理失败，请稍后重试');
  for (const table of ['trips', 'ledger', 'requests']) {
    assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0);
  }
  assert.deepEqual(
    { ...db.prepare('SELECT points,grams FROM users WHERE id=1').get() },
    { points: 0, grams: 0 },
  );
  db.exec('DROP TRIGGER fail_ledger');
  assert.equal((await post(user, '/api/trips', body, key).expect(200)).body.points, 82);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM requests').get().n, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM trips').get().n, 1);
});

test('WB08: source validation, JSON parser, schema and unknown-route error branches', async (t) => {
  const { user } = await fixture(t);
  await user.post('/api/checkin').set('Origin', 'not-a-url').send({}).expect(403);
  await user.post('/api/checkin').set('Origin', 'https://foreign.example').send({}).expect(403);
  // A matching origin must reach schema validation, not the origin rejection branch.
  const sameOrigin = await user
    .post('/api/trips')
    .set('Host', 'green.example')
    .set('Origin', 'http://green.example')
    .send({})
    .expect(400);
  assert.match(sameOrigin.body.error, /输入格式/);
  const malformed = await user
    .post('/api/trips')
    .set('Content-Type', 'application/json')
    .send('{')
    .expect(400);
  assert.equal(malformed.body.error, '请求格式不正确');
  const oversized = await user
    .post('/api/posts')
    .send({ content: 'x'.repeat(33000) })
    .expect(413);
  assert.equal(oversized.body.error, '提交内容过大');
  assert.equal((await user.get('/api/does-not-exist').expect(404)).body.error, '接口不存在');
});

test('WB09: optional demo initialization creates internally consistent sample balances and times', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-24T04:00:00Z') });
  const empty = database(t);
  assert.equal(empty.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
  const seeded = openDb(':memory:');
  t.after(() => seeded.close());
  assert.equal(seeded.prepare('SELECT COUNT(*) AS n FROM users').get().n, 6);
  assert.equal(seeded.prepare('SELECT COUNT(*) AS n FROM products').get().n, 4);
  assert.equal(seeded.prepare('SELECT COUNT(*) AS n FROM posts').get().n, 2);
  for (const user of seeded.prepare('SELECT id,points,grams FROM users').all()) {
    const totals = seeded
      .prepare(
        'SELECT COALESCE(SUM(points),0) AS points,COALESCE(SUM(grams),0) AS grams FROM trips WHERE user_id=?',
      )
      .get(user.id);
    assert.equal(user.points, totals.points);
    assert.equal(user.grams, totals.grams);
    assert.equal(
      user.points,
      seeded.prepare('SELECT COALESCE(SUM(amount),0) AS n FROM ledger WHERE user_id=?').get(user.id)
        .n,
    );
  }
  assert.equal(
    seeded
      .prepare(
        'SELECT COUNT(*) AS n FROM trips WHERE started_at IS NULL OR ended_at IS NULL OR started_at>=ended_at',
      )
      .get().n,
    0,
  );
  assert.ok(seeded.prepare('SELECT COUNT(*) AS n FROM trips').get().n > 0);
});
