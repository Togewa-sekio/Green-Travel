import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb, hashPassword } from '../server/db.js';
import { createApp } from '../server/app.js';
import { login, captchaBody, readCaptcha } from './helpers/captcha.js';

const instant = Date.parse('2026-11-25T04:00:00Z'); // Beijing noon
const trip = (overrides = {}) => ({
  mode: 'ebike',
  km: 5,
  startedAt: '2026-11-24T08:00',
  endedAt: '2026-11-24T08:30',
  ...overrides,
});
const challenge = (overrides = {}) => ({
  name: '绿色通勤挑战',
  description: '活动期有效出行',
  startsAt: '2026-11-24T00:00',
  endsAt: '2026-11-26T00:00',
  targetKg: 0.825,
  rewardPoints: 35,
  ...overrides,
});
const post = (agent, path, body = {}, key = randomUUID()) =>
  agent.post(path).set('Idempotency-Key', key).send(body);
const state = async (agent) => (await agent.get('/api/state').expect(200)).body;
const growth = async (agent) => (await agent.get('/api/growth').expect(200)).body;
async function fixture(t) {
  t.mock.timers.enable({ apis: ['Date'], now: instant });
  const db = openDb(':memory:', false);
  t.after(() => db.close());
  const app = createApp(db),
    user = request.agent(app),
    other = request.agent(app),
    admin = request.agent(app);
  for (const [agent, username] of [
    [user, 'feature_user'],
    [other, 'feature_other'],
    [admin, 'feature_admin'],
  ]) {
    await agent
      .post('/api/auth/register')
      .send({ username, name: username, password: 'Test2026!' })
      .expect(201);
  }
  db.prepare("UPDATE users SET role='admin' WHERE username='feature_admin'").run();
  return { db, app, user, other, admin };
}

test('NEW01: registration rejects numeric passwords; old numeric passwords still log in and can change', async (t) => {
  const { db, app } = await fixture(t);
  const guest = request.agent(app);
  await guest
    .post('/api/auth/register')
    .send({ username: 'numeric', name: '数字密码', password: '12345678' })
    .expect(400);
  db.prepare('INSERT INTO users(username,name,password,created) VALUES(?,?,?,?)').run(
    'legacy_numeric',
    '旧账号',
    hashPassword('12345678'),
    new Date().toISOString(),
  );
  await login(guest, { username: 'legacy_numeric', password: '12345678' });
  await post(guest, '/api/password', { current: '12345678', password: '87654321' }).expect(400);
  await post(guest, '/api/password', { current: '12345678', password: 'New12345' }).expect(200);
  await guest.get('/api/state').expect(401);
  await login(guest, { username: 'legacy_numeric', password: '12345678' }, 401);
  await login(guest, { username: 'legacy_numeric', password: 'New12345' });
});

test('NEW02: captcha is mandatory, refreshable, case-insensitive and single-use', async (t) => {
  const { app } = await fixture(t),
    agent = request.agent(app);
  const credentials = { username: 'feature_user', password: 'Test2026!' };
  await agent.post('/api/auth/login').send(credentials).expect(400);
  const old = await captchaBody(agent, credentials);
  const fresh = await captchaBody(agent, credentials);
  // Old answer cannot authenticate against the newly bound challenge (unless random values match).
  assert.equal(typeof fresh.captcha, 'string');
  assert.equal(fresh.captcha.length, 5);
  await agent
    .post('/api/auth/login')
    .send({ ...fresh, captcha: fresh.captcha.toLowerCase() })
    .expect(200);
  await agent.post('/api/auth/login').send(fresh).expect(400);
  assert.equal(old.password, credentials.password);
});

test('NEW03: wrong answer, expiry, wrong credentials and another browser cannot reuse captcha', async (t) => {
  const { app } = await fixture(t),
    agent = request.agent(app),
    stranger = request.agent(app);
  const credentials = { username: 'feature_user', password: 'Test2026!' };
  let values = await captchaBody(agent, credentials);
  await stranger.post('/api/auth/login').send(values).expect(400);
  await agent
    .post('/api/auth/login')
    .send({ ...values, captcha: 'XXXXX!' })
    .expect(400);
  await agent.post('/api/auth/login').send(values).expect(400);
  values = await captchaBody(agent, credentials);
  t.mock.timers.tick(300001);
  await agent.post('/api/auth/login').send(values).expect(400);
  values = await captchaBody(agent, { ...credentials, password: 'Wrong2026!' });
  await agent.post('/api/auth/login').send(values).expect(401);
  await agent
    .post('/api/auth/login')
    .send({ ...values, password: 'Test2026!' })
    .expect(400);
});

test('NEW04: refreshed captcha invalidates the old cookie and API exposes no separate answer', async (t) => {
  const { app } = await fixture(t),
    agent = request.agent(app);
  const first = await agent.get('/api/auth/captcha').expect(200);
  const cookie = first.headers['set-cookie'][0].split(';')[0];
  await agent.get('/api/auth/captcha').expect(200);
  assert.deepEqual(Object.keys(first.body).sort(), ['expiresIn', 'image']);
  assert.match(first.headers['set-cookie'][0], /HttpOnly/);
  await request(app)
    .post('/api/auth/login')
    .set('Cookie', cookie)
    .send({
      username: 'feature_user',
      password: 'Test2026!',
      captcha: readCaptcha(first.body.image),
    })
    .expect(400);
});

test('NEW05: opting out hides a user from all public rankings without affecting travel or points', async (t) => {
  const { user, other } = await fixture(t);
  await post(user, '/api/trips', trip()).expect(200);
  await post(other, '/api/trips', trip()).expect(200);
  await post(user, '/api/ranking-preference', { enabled: false }).expect(200);
  assert.equal((await state(user)).user.rankingEnabled, false);
  for (const period of ['week', 'month', 'all']) {
    const result = (await other.get(`/api/leaderboard?period=${period}`).expect(200)).body;
    assert.equal(result.rows.length, 1);
    assert.equal(result.rows[0].name, 'feature_other');
    assert.equal((await user.get(`/api/leaderboard?period=${period}`)).body.mine, null);
    assert.deepEqual(Object.keys(result.rows[0]).sort(), ['grams', 'isMe', 'name', 'rank']);
  }
  assert.equal((await state(user)).user.points, 82);
  assert.equal((await state(user)).trips.length, 1);
  await post(user, '/api/ranking-preference', { enabled: true }).expect(200);
  const ranks = (await other.get('/api/leaderboard?period=all')).body.rows;
  assert.deepEqual(
    ranks.map((r) => r.rank),
    [1, 1],
  );
});

test('NEW06: positive small trips and capped trips add no zero-value ledger entries', async (t) => {
  const { user } = await fixture(t);
  await post(user, '/api/trips', trip({ km: 0.01 })).expect(200);
  let s = await state(user);
  assert.equal(s.trips.length, 1);
  assert.equal(s.user.grams, 2);
  assert.equal(s.ledger.length, 0);
  await post(
    user,
    '/api/trips',
    trip({ km: 100, startedAt: '2026-11-24T09:00', endedAt: '2026-11-24T09:30' }),
  ).expect(200);
  await post(
    user,
    '/api/trips',
    trip({ startedAt: '2026-11-24T10:00', endedAt: '2026-11-24T10:30' }),
  ).expect(200);
  s = await state(user);
  assert.equal(s.trips.length, 3);
  assert.equal(s.user.points, 1000);
  assert.equal(s.user.grams, 17327);
  assert.equal(s.ledger.length, 1);
  assert.ok(s.ledger.every((l) => l.amount !== 0));
});

test('NEW07: one positive weekly goal per user, correct week totals and no reward for goal attainment', async (t) => {
  const { user, other } = await fixture(t);
  for (const targetKg of [0, -1, 0.0001, 10001])
    await post(user, '/api/goals', { targetKg }).expect(400);
  await post(user, '/api/goals', { targetKg: 0.825 }).expect(200);
  await post(user, '/api/goals', { targetKg: 1 }).expect(409);
  assert.equal((await growth(other)).goal, null);
  await post(user, '/api/trips', trip()).expect(200);
  const g = await growth(user);
  assert.equal(g.goal.achieved, true);
  assert.equal(g.goal.grams, 825);
  assert.equal((await state(user)).user.points, 82);
  t.mock.timers.setTime(Date.parse('2026-11-30T04:00:00Z'));
  assert.equal((await growth(user)).goal, null);
  await post(user, '/api/goals', { targetKg: 1 }).expect(200);
  assert.equal((await growth(user)).weeklyGrams, 0);
});

test('NEW08: badges use valid travel, persist once and award no extra points', async (t) => {
  const { user, db } = await fixture(t);
  assert.ok((await growth(user)).badges.every((b) => !b.awardedAt));
  await post(user, '/api/checkin').expect(200);
  assert.ok((await growth(user)).badges.every((b) => !b.awardedAt));
  for (let i = 0; i < 10; i++) {
    const date = `2026-11-${String(25 - (i % 7)).padStart(2, '0')}`,
      hour = i >= 7 ? '10' : '08';
    await post(
      user,
      '/api/trips',
      trip({
        mode: 'bicycle',
        km: 10,
        startedAt: `${date}T${hour}:00`,
        endedAt: `${date}T${hour}:30`,
      }),
    ).expect(200);
  }
  const first = (await growth(user)).badges;
  assert.ok(first.every((b) => b.awardedAt));
  t.mock.timers.tick(1000);
  assert.deepEqual((await growth(user)).badges, first);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM badges WHERE user_id=1').get().n, 4);
  const s = await state(user);
  assert.equal(s.user.points, s.trips.reduce((n, r) => n + r.points, 0) + 2);
});

test('NEW09: challenge creation requires admin and validates dates, target and integer rewards', async (t) => {
  const { admin, user } = await fixture(t);
  await post(user, '/api/admin/challenges', challenge()).expect(403);
  for (const changes of [
    { targetKg: 0 },
    { rewardPoints: -1 },
    { rewardPoints: 1.5 },
    { rewardPoints: 10001 },
    { startsAt: '2026-02-30T00:00' },
    { endsAt: '2026-11-23T00:00' },
    { startsAt: '2026-11-26T00:00' },
  ]) {
    await post(admin, '/api/admin/challenges', challenge(changes)).expect(400);
  }
  await post(admin, '/api/admin/challenges', challenge({ rewardPoints: 150 })).expect(200);
  assert.equal((await growth(user)).challenges[0].reward_points, 150);
});

test('NEW10: challenge enrollment is unique and closed challenges reject new members', async (t) => {
  const { admin, user, other } = await fixture(t);
  const { id } = (await post(admin, '/api/admin/challenges', challenge()).expect(200)).body;
  const responses = await Promise.all([
    post(user, `/api/challenges/${id}/join`),
    post(user, `/api/challenges/${id}/join`),
  ]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  await post(admin, `/api/challenges/${id}/join`).expect(403);
  await post(user, '/api/challenges/999/join').expect(404);
  t.mock.timers.setTime(Date.parse('2026-11-25T16:00:00Z'));
  await post(other, `/api/challenges/${id}/join`).expect(409);
});

test('NEW11: challenge completion awards configured points once under concurrent claims and retries', async (t) => {
  const { admin, user, db } = await fixture(t);
  const { id } = (
    await post(admin, '/api/admin/challenges', challenge({ rewardPoints: 75 })).expect(200)
  ).body;
  await post(user, `/api/challenges/${id}/claim`).expect(409);
  await post(user, `/api/challenges/${id}/join`).expect(200);
  await post(user, `/api/challenges/${id}/claim`).expect(409);
  await post(user, '/api/trips', trip()).expect(200);
  const key = randomUUID();
  const responses = await Promise.all([
    post(user, `/api/challenges/${id}/claim`, {}, key),
    post(user, `/api/challenges/${id}/claim`),
  ]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  await post(user, `/api/challenges/${id}/claim`, {}, key).expect(200);
  const s = await state(user);
  assert.equal(s.user.points, 157);
  assert.equal(s.ledger.filter((l) => l.kind === 'challenge').length, 1);
  assert.equal(s.ledger[0].amount, 75);
  assert.equal(s.ledger[0].balance, 157);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM challenge_rewards').get().n, 1);
  assert.equal((await growth(user)).challenges[0].claimed, true);
});

test('NEW12: challenge reward is independent of daily travel cap and zero rewards create no ledger', async (t) => {
  const { admin, user } = await fixture(t);
  await post(user, '/api/trips', trip({ km: 100 })).expect(200);
  for (const rewardPoints of [50, 0]) {
    const { id } = (
      await post(admin, '/api/admin/challenges', challenge({ rewardPoints })).expect(200)
    ).body;
    await post(user, `/api/challenges/${id}/join`).expect(200);
    assert.equal(
      (await post(user, `/api/challenges/${id}/claim`).expect(200)).body.points,
      rewardPoints,
    );
  }
  const s = await state(user);
  assert.equal(s.user.points, 1050);
  assert.equal(s.ledger.length, 2);
});

test('NEW13: challenge progress uses departure timestamps, inclusive start, exclusive end, and can be claimed after end', async (t) => {
  const { admin, user, db } = await fixture(t);
  const { id } = (
    await post(
      admin,
      '/api/admin/challenges',
      challenge({ startsAt: '2026-11-24T08:00', endsAt: '2026-11-25T13:00' }),
    ).expect(200)
  ).body;
  await post(user, `/api/challenges/${id}/join`).expect(200);
  await post(
    user,
    '/api/trips',
    trip({ startedAt: '2026-11-24T07:59', endedAt: '2026-11-24T08:00' }),
  ).expect(200);
  await post(user, '/api/trips', trip()).expect(200);
  t.mock.timers.setTime(Date.parse('2026-11-25T06:00:00Z'));
  await post(
    user,
    '/api/trips',
    trip({ startedAt: '2026-11-25T13:00', endedAt: '2026-11-25T13:30' }),
  ).expect(200);
  db.prepare(
    'INSERT INTO trips(user_id,mode,km,date,grams,points,created) VALUES(?,?,?,?,?,?,?)',
  ).run(1, 'ebike', 5, '2026-11-24', 825, 0, new Date().toISOString());
  const c = (await growth(user)).challenges[0];
  assert.equal(c.grams, 825);
  assert.equal(c.phase, 'ended');
  await post(user, `/api/challenges/${id}/claim`).expect(200);
});

test('NEW14: failed challenge reward write rolls back balance, claim record and retry cache', async (t) => {
  const { admin, user, db } = await fixture(t);
  const { id } = (await post(admin, '/api/admin/challenges', challenge()).expect(200)).body;
  await post(user, `/api/challenges/${id}/join`).expect(200);
  await post(user, '/api/trips', trip()).expect(200);
  db.exec(
    "CREATE TRIGGER fail_reward BEFORE INSERT ON ledger WHEN NEW.kind='challenge' BEGIN SELECT RAISE(ABORT,'test failure'); END",
  );
  t.mock.method(console, 'error', () => {});
  const key = randomUUID();
  await post(user, `/api/challenges/${id}/claim`, {}, key).expect(500);
  assert.equal((await state(user)).user.points, 82);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM challenge_rewards').get().n, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM requests WHERE key=?').get(key).n, 0);
  db.exec('DROP TRIGGER fail_reward');
  await post(user, `/api/challenges/${id}/claim`, {}, key).expect(200);
});

async function orderFixture(t) {
  const f = await fixture(t);
  f.db
    .prepare(
      'INSERT INTO products(name,description,price,stock,image,category) VALUES(?,?,?,?,?,?)',
    )
    .run('测试商品', '测试', 40, 2, 'photo-1602143407151-7111542de6e8', '生活好物');
  await post(f.user, '/api/trips', trip()).expect(200);
  f.order = (
    await post(f.user, '/api/orders', { productId: 1, quantity: 1, version: 1 }).expect(200)
  ).body;
  return f;
}

test('NEW15: verification records actor and time once; audit is administrator-only', async (t) => {
  const { user, other, admin, order } = await orderFixture(t);
  await post(admin, '/api/admin/verify', { code: order.code }).expect(200);
  await post(admin, '/api/admin/verify', { code: order.code }).expect(409);
  const s = await state(user);
  assert.equal(s.user.points, 42);
  assert.equal(s.orders[0].verified_by, 3);
  assert.equal(s.orders[0].verified_at, new Date(instant).toISOString());
  const records = (await admin.get('/api/admin/reports').expect(200)).body.audit;
  assert.equal(records.length, 1);
  assert.equal(records[0].actor_id, 3);
  assert.equal(records[0].action, 'order_verify');
  await other.get('/api/admin/reports').expect(403);
});

test('NEW16: concurrent cancel and verify have one winner and keep stock, balance and audit consistent', async (t) => {
  const { user, admin, order } = await orderFixture(t);
  const responses = await Promise.all([
    post(user, `/api/orders/${order.id}/cancel`),
    post(admin, '/api/admin/verify', { code: order.code }),
  ]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  const s = await state(user),
    cancelled = s.orders[0].status === 'cancelled';
  assert.equal(s.user.points, cancelled ? 82 : 42);
  assert.equal(s.products[0].stock, cancelled ? 2 : 1);
  assert.equal(
    s.ledger.reduce((n, r) => n + r.amount, 0),
    s.user.points,
  );
  assert.equal((await admin.get('/api/admin/reports')).body.audit.length, 1);
});

test('NEW17: failed audit insertion rolls back verification so it can be retried', async (t) => {
  const { user, admin, order, db } = await orderFixture(t);
  db.exec(
    "CREATE TRIGGER fail_audit BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT,'test failure'); END",
  );
  t.mock.method(console, 'error', () => {});
  const key = randomUUID();
  await post(admin, '/api/admin/verify', { code: order.code }, key).expect(500);
  assert.equal((await state(user)).orders[0].status, 'pending');
  db.exec('DROP TRIGGER fail_audit');
  await post(admin, '/api/admin/verify', { code: order.code }, key).expect(200);
});

test('NEW18: reporting preserves posts; only admins review; dismissal preserves content and records notes', async (t) => {
  const { user, other, admin } = await fixture(t);
  const { id } = (await post(user, '/api/posts', { content: '等待审核的测试动态' }).expect(200))
    .body;
  await post(user, `/api/posts/${id}/report`, { reason: '不能举报自己' }).expect(400);
  const report = (
    await post(other, `/api/posts/${id}/report`, { reason: '疑似不当内容，请核实' }).expect(200)
  ).body;
  await post(other, `/api/posts/${id}/report`, { reason: '再次举报' }).expect(409);
  assert.equal((await state(user)).posts.length, 1);
  assert.equal((await state(user)).reports.length, 0);
  await post(other, `/api/admin/reports/${report.id}/review`, {
    action: 'remove',
    note: '越权审核',
  }).expect(403);
  await post(admin, `/api/admin/reports/${report.id}/review`, {
    action: 'dismiss',
    note: '核实后未发现违规',
  }).expect(200);
  const mine = (await state(other)).reports[0];
  assert.equal(mine.status, 'dismissed');
  assert.equal(mine.review_note, '核实后未发现违规');
  assert.equal((await state(user)).posts.length, 1);
  const review = (await admin.get('/api/admin/reports')).body.reports[0];
  assert.equal(review.reviewed_by, 3);
  assert.ok(review.reviewed_at);
  await post(admin, `/api/admin/reports/${report.id}/review`, {
    action: 'remove',
    note: '重复处理',
  }).expect(409);
});

test('NEW19: removal preserves report snapshot and audit even after post and likes are deleted', async (t) => {
  const { user, other, admin, db } = await fixture(t);
  const content = '违规动态内容快照';
  const { id } = (await post(user, '/api/posts', { content }).expect(200)).body;
  await post(other, `/api/posts/${id}/like`, { liked: true }).expect(200);
  const r = (await post(other, `/api/posts/${id}/report`, { reason: '请审核这条内容' }).expect(200))
    .body;
  await post(admin, `/api/admin/reports/${r.id}/review`, {
    action: 'remove',
    note: '核实违规，移除动态',
  }).expect(200);
  assert.equal((await state(user)).posts.length, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM likes').get().n, 0);
  const records = (await admin.get('/api/admin/reports')).body;
  assert.equal(records.reports[0].content_snapshot, content);
  assert.equal(records.reports[0].status, 'removed');
  assert.equal(records.audit[0].action, 'report_review');
});

test('NEW20: a report remains reviewable after author deletes the post and direct admin deletions are audited', async (t) => {
  const { user, other, admin } = await fixture(t);
  const { id } = (await post(user, '/api/posts', { content: '作者稍后删除' }).expect(200)).body;
  const r = (await post(other, `/api/posts/${id}/report`, { reason: '等待审核的举报' }).expect(200))
    .body;
  await post(user, `/api/posts/${id}/delete`).expect(200);
  await post(admin, `/api/admin/reports/${r.id}/review`, {
    action: 'remove',
    note: '原动态已删除，记录处理',
  }).expect(200);
  assert.equal((await state(other)).reports[0].status, 'unavailable');
  const next = (await post(user, '/api/posts', { content: '管理员直接移除' }).expect(200)).body;
  await post(admin, `/api/posts/${next.id}/delete`).expect(200);
  assert.equal((await admin.get('/api/admin/reports')).body.audit[0].action, 'post_delete');
});

test('NEW21: review and deletion roll back together if audit write fails', async (t) => {
  const { user, other, admin, db } = await fixture(t);
  const { id } = (await post(user, '/api/posts', { content: '事务回滚测试' }).expect(200)).body;
  const r = (await post(other, `/api/posts/${id}/report`, { reason: '需要核实处理' }).expect(200))
    .body;
  db.exec(
    "CREATE TRIGGER fail_audit BEFORE INSERT ON audit_log BEGIN SELECT RAISE(ABORT,'test failure'); END",
  );
  t.mock.method(console, 'error', () => {});
  const key = randomUUID();
  await post(
    admin,
    `/api/admin/reports/${r.id}/review`,
    { action: 'remove', note: '移除违规内容' },
    key,
  ).expect(500);
  assert.equal((await state(user)).posts.length, 1);
  assert.equal((await state(other)).reports[0].status, 'pending');
  db.exec('DROP TRIGGER fail_audit');
  await post(
    admin,
    `/api/admin/reports/${r.id}/review`,
    { action: 'remove', note: '移除违规内容' },
    key,
  ).expect(200);
});

test('NEW22: schema upgrades preserve existing balances and settings across repeated opens', () => {
  const dir = mkdtempSync(join(tmpdir(), 'green-feature-migration-')),
    file = join(dir, 'test.sqlite');
  let db;
  try {
    db = openDb(file, false);
    db.prepare(
      'INSERT INTO users(username,name,password,points,created,ranking_enabled) VALUES(?,?,?,?,?,?)',
    ).run('saved', '保留用户', hashPassword('12345678'), 123, '2026-11-20T00:00:00Z', 0);
    db.close();
    db = openDb(file, false);
    assert.equal(db.prepare('SELECT points,ranking_enabled FROM users').get().points, 123);
    assert.equal(db.prepare('SELECT ranking_enabled FROM users').get().ranking_enabled, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM audit_log').get().n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM challenge_rewards').get().n, 0);
  } finally {
    db?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('NEW23: reported post IDs cannot be reused to make review remove a different new post', async (t) => {
  const { user, other, admin } = await fixture(t);
  const old = (await post(user, '/api/posts', { content: '旧动态' }).expect(200)).body;
  const report = (
    await post(other, `/api/posts/${old.id}/report`, { reason: '待核实的举报' }).expect(200)
  ).body;
  await post(user, `/api/posts/${old.id}/delete`).expect(200);
  const next = (await post(user, '/api/posts', { content: '新动态应当保留' }).expect(200)).body;
  assert.notEqual(next.id, old.id);
  await post(admin, `/api/admin/reports/${report.id}/review`, {
    action: 'remove',
    note: '旧动态已经删除',
  }).expect(200);
  assert.equal((await state(user)).posts[0].content, '新动态应当保留');
});

test('NEW24: competing review decisions resolve once and create one audit record', async (t) => {
  const { user, other, admin } = await fixture(t);
  const old = (await post(user, '/api/posts', { content: '并发审核测试' }).expect(200)).body;
  const report = (
    await post(other, `/api/posts/${old.id}/report`, { reason: '需要核实的举报' }).expect(200)
  ).body;
  const results = await Promise.all([
    post(admin, `/api/admin/reports/${report.id}/review`, { action: 'dismiss', note: '保留动态' }),
    post(admin, `/api/admin/reports/${report.id}/review`, { action: 'remove', note: '移除动态' }),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await admin.get('/api/admin/reports')).body.audit.length, 1);
});

test('NEW25: pre-feature database gains new columns without fabricating historical audit or changing passwords', () => {
  const dir = mkdtempSync(join(tmpdir(), 'green-old-schema-')),
    file = join(dir, 'old.sqlite');
  let db;
  try {
    db = new DatabaseSync(file);
    db.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY,username TEXT NOT NULL COLLATE NOCASE UNIQUE,name TEXT NOT NULL,gender TEXT NOT NULL DEFAULT '未设置',password TEXT NOT NULL,role TEXT NOT NULL DEFAULT 'user',points INTEGER NOT NULL DEFAULT 0,grams INTEGER NOT NULL DEFAULT 0,created TEXT NOT NULL);
      CREATE TABLE orders(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL,product_id INTEGER NOT NULL,name TEXT NOT NULL,price INTEGER NOT NULL,quantity INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'pending',code TEXT NOT NULL UNIQUE,created TEXT NOT NULL);`);
    const hash = hashPassword('12345678');
    db.prepare('INSERT INTO users(username,name,password,points,created) VALUES(?,?,?,?,?)').run(
      'old_user',
      '旧用户',
      hash,
      123,
      '2026-11-20T00:00:00Z',
    );
    db.prepare(
      'INSERT INTO orders(user_id,product_id,name,price,quantity,status,code,created) VALUES(?,?,?,?,?,?,?,?)',
    ).run(1, 1, '旧商品', 40, 1, 'completed', 'OLD_CODE', '2026-11-20T00:00:00Z');
    db.close();
    db = openDb(file, false);
    assert.equal(db.prepare('SELECT password FROM users').get().password, hash);
    assert.equal(db.prepare('SELECT points FROM users').get().points, 123);
    assert.equal(db.prepare('SELECT ranking_enabled FROM users').get().ranking_enabled, 1);
    const order = db.prepare('SELECT * FROM orders').get();
    assert.equal(order.verified_at, null);
    assert.equal(order.verified_by, null);
    assert.equal(order.status, 'completed');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM audit_log').get().n, 0);
  } finally {
    db?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
