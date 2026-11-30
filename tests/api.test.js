import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb, hashPassword, verifyPassword, transaction } from '../server/db.js';
import { createApp } from '../server/app.js';
import { login } from './helpers/captcha.js';
import {
  estimate,
  day,
  shiftDay,
  weekStart,
  attendancePeriods,
  parseTripTime,
} from '../server/domain.js';

async function fixture(t) {
  const db = openDb(':memory:', false);
  const app = createApp(db);
  const user = request.agent(app),
    other = request.agent(app),
    admin = request.agent(app);
  for (const [username, role] of [
    ['tester', 'user'],
    ['other', 'user'],
    ['admin', 'admin'],
  ])
    db.prepare('INSERT INTO users(username,name,role,password,created) VALUES(?,?,?,?,?)').run(
      username,
      username,
      role,
      hashPassword('Password123!'),
      new Date().toISOString(),
    );
  for (const [agent, username] of [
    [user, 'tester'],
    [other, 'other'],
    [admin, 'admin'],
  ])
    await login(agent, { username, password: 'Password123!' });
  db.prepare(
    'INSERT INTO products(name,description,price,stock,image,category) VALUES(?,?,?,?,?,?)',
  ).run('测试商品', '测试', 40, 2, 'photo-1602143407151-7111542de6e8', '生活好物');
  t.after(() => db.close());
  return { db, app, user, other, admin };
}
function post(agent, path, body = {}, key = randomUUID()) {
  return agent.post(path).set('Idempotency-Key', key).send(body);
}
const trip = ({ date = day(-1), ...overrides } = {}) => ({
  mode: 'ebike',
  km: 5,
  startedAt: `${date}T00:00`,
  endedAt: `${date}T00:01`,
  ...overrides,
});
test('formula: factors, precision and input validation', () => {
  assert.deepEqual(estimate('ebike', 5), { grams: 825, points: 82 });
  assert.deepEqual(estimate('bus', 5), { grams: 500, points: 50 });
  assert.deepEqual(estimate('running', 5), { grams: 900, points: 90 });
  assert.deepEqual(estimate('shared_bike', 0.03), { grams: 5, points: 0 });
  for (const args of [
    ['plane', 5],
    ['ebike', 0],
    ['bus', 201],
    ['bus', NaN],
  ])
    assert.throws(() => estimate(...args));
});
test('travel timestamps are strict minute-precision Beijing times', () => {
  assert.equal(parseTripTime('2026-10-25T08:30'), Date.parse('2026-10-25T00:30:00Z'));
  assert.equal(parseTripTime('2024-02-29T00:00'), Date.parse('2024-02-28T16:00:00Z'));
  for (const value of [
    '2026-02-29T08:00',
    '2026-04-31T08:00',
    '2026-10-25T24:00',
    '2026-10-25T08:60',
    '2026-10-25T08:00Z',
    '2026-10-25',
    null,
  ])
    assert.ok(Number.isNaN(parseTripTime(value)));
});
test('same-mode same-distance return trips, adjacent intervals and separate users are allowed', async (t) => {
  const { user, other } = await fixture(t);
  const morning = trip({ startedAt: `${day(-1)}T08:00`, endedAt: `${day(-1)}T08:30` });
  await post(user, '/api/trips', morning).expect(200);
  await post(user, '/api/trips', {
    ...morning,
    startedAt: `${day(-1)}T18:00`,
    endedAt: `${day(-1)}T18:30`,
  }).expect(200);
  await post(user, '/api/trips', {
    ...morning,
    startedAt: `${day(-1)}T08:30`,
    endedAt: `${day(-1)}T09:00`,
  }).expect(200);
  await post(other, '/api/trips', morning).expect(200);
  const s = (await user.get('/api/state')).body;
  assert.equal(s.trips.length, 3);
  assert.equal(s.user.points, 246);
  assert.equal(s.trips[0].started_at, `${day(-1)}T18:00`);
  assert.equal(s.trips[0].ended_at, `${day(-1)}T18:30`);
});
test('duplicate and overlapping intervals cannot be bypassed by changing mode or distance', async (t) => {
  const { user } = await fixture(t);
  const date = day(-1);
  await post(
    user,
    '/api/trips',
    trip({ startedAt: `${date}T08:00`, endedAt: `${date}T09:00` }),
  ).expect(200);
  for (const [start, end] of [
    ['08:00', '09:00'],
    ['08:15', '08:45'],
    ['07:30', '08:30'],
    ['08:30', '09:30'],
    ['07:00', '10:00'],
  ]) {
    await post(
      user,
      '/api/trips',
      trip({ mode: 'bus', km: 7, startedAt: `${date}T${start}`, endedAt: `${date}T${end}` }),
    ).expect(409);
  }
  const s = (await user.get('/api/state')).body;
  assert.equal(s.trips.length, 1);
  assert.equal(s.ledger.length, 1);
  assert.equal(s.user.points, 82);
});
test('timestamps are required, chronological, real dates, not in future, and within the backfill window', async (t) => {
  const { user } = await fixture(t);
  for (const changes of [
    { startedAt: undefined },
    { endedAt: undefined },
    { endedAt: `${day(-1)}T00:00` },
    { endedAt: `${day(-2)}T23:59` },
    { startedAt: '2026-02-30T08:00' },
    { endedAt: '2026-04-31T09:00' },
    { startedAt: `${day(-1)}T24:00` },
    { endedAt: `${day(-1)}T12:60` },
    { endedAt: `${day(1)}T00:00` },
  ])
    await post(user, '/api/trips', trip(changes)).expect(400);
  await post(user, '/api/trips', trip({ date: day(-8) })).expect(400);
  await post(user, '/api/trips', { mode: 'bus', km: 5, date: day(-1) }).expect(400);
  await post(user, '/api/trips', trip({ date: day(-7) })).expect(200);
});
test('cross-midnight journeys belong only to their start date and exported times persist', async (t) => {
  const { user } = await fixture(t);
  await post(
    user,
    '/api/trips',
    trip({ startedAt: `${day(-2)}T23:30`, endedAt: `${day(-1)}T00:30` }),
  ).expect(200);
  await post(
    user,
    '/api/trips',
    trip({ startedAt: `${day(-1)}T00:15`, endedAt: `${day(-1)}T00:45` }),
  ).expect(409);
  const s = (await user.get('/api/state')).body;
  assert.equal(s.trips[0].date, day(-2));
  assert.equal(s.user.points, 82);
  const csv = await user.get('/api/export').expect(200);
  assert.match(csv.text, /出发时间\(北京时间\),结束时间\(北京时间\)/);
  assert.ok(csv.text.includes(`${day(-2)} 23:30,${day(-1)} 00:30`));
});
test('legacy database migration preserves balances and unknown times and remains restart-safe', () => {
  const dir = mkdtempSync(join(tmpdir(), 'green-travel-migration-'));
  const file = join(dir, 'legacy.sqlite');
  let db = new DatabaseSync(file);
  try {
    db.exec(`CREATE TABLE trips(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL,mode TEXT NOT NULL,km REAL NOT NULL,date TEXT NOT NULL,grams INTEGER NOT NULL,points INTEGER NOT NULL,created TEXT NOT NULL);
      INSERT INTO trips VALUES(1,1,'ebike',5,'2026-10-20',825,82,'2026-10-20T00:00:00Z');`);
    db.close();
    db = openDb(file, false);
    const legacy = db.prepare('SELECT * FROM trips').get();
    assert.equal(legacy.grams, 825);
    assert.equal(legacy.points, 82);
    assert.equal(legacy.started_at, null);
    assert.equal(legacy.ended_at, null);
    db.close();
    db = openDb(file, false);
    assert.deepEqual(db.prepare('SELECT * FROM trips').get(), legacy);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test('calendar uses Shanghai dates, Monday weeks and closed backfill windows', () => {
  assert.equal(day(0, new Date('2026-10-20T16:01:00Z')), '2026-10-21');
  assert.equal(weekStart('2026-10-20'), '2026-10-19');
  assert.equal(shiftDay('2026-03-01', -1), '2026-02-28');
  assert.deepEqual(attendancePeriods('2026-10-20'), [
    { kind: 'weekly', start: '2026-10-05', end: '2026-10-11', reward: 20 },
    { kind: 'monthly', start: '2026-09-01', end: '2026-09-30', reward: 100 },
  ]);
  assert.equal(attendancePeriods('2026-03-10')[1].end, '2026-02-28');
});
test('password hashes use unique salts', () => {
  const a = hashPassword('abc12345'),
    b = hashPassword('abc12345');
  assert.notEqual(a, b);
  assert.ok(verifyPassword('abc12345', a));
  assert.ok(!verifyPassword('wrong', a));
});
test('register, case-insensitive uniqueness, protected state and logout', async (t) => {
  const { app } = await fixture(t);
  const agent = request.agent(app);
  await agent.get('/api/state').expect(401);
  await agent
    .post('/api/auth/register')
    .send({ username: 'newuser', password: 'Password123!', name: '新用户' })
    .expect(201);
  const s = (await agent.get('/api/state').expect(200)).body;
  assert.equal(s.user.points, 0);
  assert.equal(s.user.password, undefined);
  await agent
    .post('/api/auth/register')
    .send({ username: 'NEWUSER', password: 'Password123!', name: '重复' })
    .expect(409);
  await agent.post('/api/auth/logout').send({}).expect(200);
  await agent.get('/api/state').expect(401);
  await login(agent, { username: 'newuser', password: 'WrongPass123!' }, 401);
});
test('travel credits server-computed values and rejects duplicate journeys', async (t) => {
  const { user } = await fixture(t);
  const result = (
    await post(user, '/api/trips', { ...trip(), points: 99999, grams: 99999 }).expect(200)
  ).body;
  assert.equal(result.points, 82);
  assert.equal(result.grams, 825);
  await post(user, '/api/trips', trip()).expect(409);
  const s = (await user.get('/api/state')).body;
  assert.equal(s.user.points, 82);
  assert.equal(s.user.grams, 825);
  assert.equal(s.ledger.length, 1);
});
test('idempotency retries preserve a single update and reject changed bodies', async (t) => {
  const { user } = await fixture(t);
  const key = randomUUID();
  const first = (await post(user, '/api/trips', trip(), key).expect(200)).body;
  assert.deepEqual((await post(user, '/api/trips', trip(), key).expect(200)).body, first);
  await post(user, '/api/trips', trip({ km: 6 }), key).expect(409);
  assert.equal((await user.get('/api/state')).body.trips.length, 1);
});
test('input validation rejects invalid dates, modes, precision and missing request keys', async (t) => {
  const { user } = await fixture(t);
  for (const b of [
    trip({ km: -1 }),
    trip({ km: 0 }),
    trip({ km: 201 }),
    trip({ km: 1.001 }),
    trip({ km: '5' }),
    trip({ date: shiftDay(day(), 1) }),
    trip({ date: shiftDay(day(), -8) }),
    trip({ date: '2026-02-30' }),
    trip({ mode: 'car' }),
  ])
    await post(user, '/api/trips', b).expect(400);
  await user.post('/api/trips').send(trip()).expect(400);
  assert.equal((await user.get('/api/state')).body.trips.length, 0);
});
test('daily points cap does not discard carbon records or affect other days', async (t) => {
  const { user } = await fixture(t);
  assert.equal(
    (await post(user, '/api/trips', trip({ mode: 'bicycle', km: 100 }))).body.points,
    1000,
  );
  const second = (
    await post(
      user,
      '/api/trips',
      trip({ km: 10, startedAt: `${day(-1)}T00:01`, endedAt: `${day(-1)}T00:02` }),
    )
  ).body;
  assert.equal(second.points, 0);
  assert.ok(second.capped);
  assert.equal(
    (await post(user, '/api/trips', trip({ date: shiftDay(day(), -2) }))).body.points,
    82,
  );
  const s = (await user.get('/api/state')).body;
  assert.equal(s.user.points, 1082);
  assert.equal(s.user.grams, 20475);
});
test('check-in is one per Shanghai day and is not travel attendance', async (t) => {
  const { user } = await fixture(t);
  await post(user, '/api/checkin').expect(200);
  await post(user, '/api/checkin').expect(409);
  const s = (await user.get('/api/state')).body;
  assert.equal(s.user.points, 2);
  assert.equal(s.trips.length, 0);
  assert.equal(s.attendance[0].count, 0);
});
test('redemption is atomic, idempotent and cancellation refunds only once', async (t) => {
  const { user, db } = await fixture(t);
  await post(user, '/api/trips', trip());
  const key = randomUUID();
  const order = (
    await post(user, '/api/orders', { productId: 1, quantity: 2, version: 1 }, key).expect(200)
  ).body;
  await post(user, '/api/orders', { productId: 1, quantity: 2, version: 1 }, key).expect(200);
  let s = (await user.get('/api/state')).body;
  assert.equal(s.user.points, 2);
  assert.equal(s.products[0].stock, 0);
  assert.equal(s.orders.length, 1);
  await post(user, '/api/orders', { productId: 1, quantity: 1, version: 2 }).expect(409);
  await post(user, `/api/orders/${order.id}/cancel`).expect(200);
  await post(user, `/api/orders/${order.id}/cancel`).expect(409);
  s = (await user.get('/api/state')).body;
  assert.equal(s.user.points, 82);
  assert.equal(s.products[0].stock, 2);
  assert.equal(s.orders[0].status, 'cancelled');
  assert.equal(
    s.ledger.reduce((n, r) => n + r.amount, 0),
    s.user.points,
  );
});
test('insufficient points and stale product versions leave all data unchanged', async (t) => {
  const { user } = await fixture(t);
  await post(user, '/api/orders', { productId: 1, quantity: 1, version: 1 }).expect(409);
  await post(user, '/api/trips', trip());
  await post(user, '/api/orders', { productId: 1, quantity: 1, version: 99 }).expect(409);
  const s = (await user.get('/api/state')).body;
  assert.equal(s.orders.length, 0);
  assert.equal(s.products[0].stock, 2);
  assert.equal(s.user.points, 82);
});
test('concurrent last-stock requests cannot oversell', async (t) => {
  const { user, other, db } = await fixture(t);
  db.prepare('UPDATE products SET stock=1').run();
  await post(user, '/api/trips', trip());
  await post(other, '/api/trips', trip());
  const results = await Promise.all([
    post(user, '/api/orders', { productId: 1, quantity: 1, version: 1 }),
    post(other, '/api/orders', { productId: 1, quantity: 1, version: 1 }),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM orders').get().n, 1);
});
test('order ownership, administrator verification and immutable historical pricing', async (t) => {
  const { user, other, admin, db } = await fixture(t);
  await post(user, '/api/trips', trip());
  const o = (await post(user, '/api/orders', { productId: 1, quantity: 1, version: 1 })).body;
  await post(other, `/api/orders/${o.id}/cancel`).expect(404);
  await post(user, '/api/admin/verify', { code: o.code }).expect(403);
  await post(admin, '/api/admin/verify', { code: o.code.toLowerCase() }).expect(200);
  await post(admin, '/api/admin/verify', { code: o.code }).expect(409);
  await post(user, `/api/orders/${o.id}/cancel`).expect(409);
  db.prepare('UPDATE products SET price=90 WHERE id=1').run();
  assert.equal((await user.get('/api/state')).body.orders[0].price, 40);
});
test('leaderboard filters weeks and months, excludes admin and handles ties', async (t) => {
  const { user, other, admin } = await fixture(t);
  // Anchor to a day that is inside both the current week and the current month.
  const date = weekStart() >= `${day().slice(0, 7)}-01` ? weekStart() : day();
  await post(user, '/api/trips', trip({ date }));
  await post(other, '/api/trips', trip({ date }));
  await post(admin, '/api/trips', trip({ date }));
  for (const period of ['week', 'month', 'all']) {
    const rows = (await user.get(`/api/leaderboard?period=${period}`)).body.rows;
    assert.equal(rows.length, 2);
    assert.deepEqual(
      rows.map((r) => r.rank),
      [1, 1],
    );
    assert.equal(rows[0].grams, 825);
  }
  await user.get('/api/leaderboard?period=invalid').expect(400);
});
test('community handles text safely, likes idempotently and enforces deletion ownership', async (t) => {
  const { user, other, admin } = await fixture(t);
  const content = '<script>alert(1)</script>\n我的绿色日常';
  const p = (await post(user, '/api/posts', { content }).expect(200)).body;
  await post(other, `/api/posts/${p.id}/delete`).expect(403);
  await post(other, `/api/posts/${p.id}/like`, { liked: true });
  await post(other, `/api/posts/${p.id}/like`, { liked: true });
  let s = (await user.get('/api/state')).body;
  assert.equal(s.posts[0].content, content);
  assert.equal(s.posts[0].likes, 1);
  assert.equal(s.user.points, 0);
  await post(admin, `/api/posts/${p.id}/delete`).expect(200);
  assert.equal((await user.get('/api/state')).body.posts.length, 0);
  await post(user, '/api/posts', { content: '  ' }).expect(400);
  await post(user, '/api/posts', { content: 'a'.repeat(501) }).expect(400);
});
test('attendance requires every day, rewards only once, weekly and monthly independent', async (t) => {
  const { user, db } = await fixture(t);
  const p = attendancePeriods()[0];
  await post(user, '/api/rewards', { kind: 'weekly' }).expect(409);
  for (let d = p.start; d <= p.end; d = shiftDay(d, 1))
    db.prepare(
      'INSERT INTO trips(user_id,mode,km,date,grams,points,created) VALUES(1,?,?,?,?,?,?)',
    ).run('running', 1, d, 180, 0, new Date().toISOString());
  assert.equal((await user.get('/api/state')).body.attendance[0].eligible, true);
  await post(user, '/api/rewards', { kind: 'weekly' }).expect(200);
  await post(user, '/api/rewards', { kind: 'weekly' }).expect(409);
  assert.equal((await user.get('/api/state')).body.user.points, 20);
});
test('profile permissions and password change invalidates all sessions', async (t) => {
  const { user, app } = await fixture(t);
  const second = request.agent(app);
  await login(second, { username: 'tester', password: 'Password123!' });
  await post(user, '/api/profile', {
    name: '新昵称',
    gender: '女',
    role: 'admin',
    points: 999,
  }).expect(200);
  let s = (await user.get('/api/state')).body;
  assert.equal(s.user.name, '新昵称');
  assert.equal(s.user.role, 'user');
  assert.equal(s.user.points, 0);
  await post(user, '/api/password', { current: 'WrongPass!', password: 'NewPassword123!' }).expect(
    400,
  );
  await post(user, '/api/password', {
    current: 'Password123!',
    password: 'NewPassword123!',
  }).expect(200);
  await user.get('/api/state').expect(401);
  await second.get('/api/state').expect(401);
  await login(user, { username: 'tester', password: 'NewPassword123!' });
});
test('administrator product operations require role, validate stock and enforce optimistic versions', async (t) => {
  const { user, admin } = await fixture(t);
  const p = {
    name: '新好物',
    description: '环保',
    price: 50,
    stock: 0,
    image: 'photo-1602143407151-7111542de6e8',
    category: '生活好物',
    active: true,
  };
  await post(user, '/api/admin/products', p).expect(403);
  await user.get('/api/admin/overview').expect(403);
  await post(admin, '/api/admin/products', { ...p, stock: -1 }).expect(400);
  await post(admin, '/api/admin/products', p).expect(200);
  await post(admin, '/api/admin/products/2', { ...p, active: false, version: 1 }).expect(200);
  await post(admin, '/api/admin/products/2', { ...p, version: 1 }).expect(409);
  assert.equal((await user.get('/api/state')).body.products.length, 1);
  assert.equal((await admin.get('/api/state')).body.products.length, 2);
});
test('user export is administrator-only and contains all accounts, current balances and no secrets', async (t) => {
  const { app, user, other, admin, db } = await fixture(t);
  await request(app).get('/api/admin/users/export').expect(401);
  await user.get('/api/admin/users/export').expect(403);
  await other.get('/api/admin/users/export').expect(403);
  await post(user, '/api/trips', trip()).expect(200);
  await post(user, '/api/orders', { productId: 1, quantity: 1, version: 1 }).expect(200);
  db.prepare('UPDATE users SET name=?,created=? WHERE username=?').run(
    '林,"小满"',
    '2026-11-16T16:30:00Z',
    'tester',
  );
  const csv = await admin.get('/api/admin/users/export').expect(200);
  assert.match(csv.headers['content-type'], /text\/csv; charset=utf-8/);
  assert.match(
    csv.headers['content-disposition'],
    /attachment; filename="green-travel-users-\d{4}-\d{2}-\d{2}\.csv"/,
  );
  assert.equal(csv.headers['cache-control'], 'no-store');
  assert.equal(csv.text.charCodeAt(0), 0xfeff);
  const lines = csv.text.trimEnd().split('\r\n');
  assert.equal(lines.length, 4);
  assert.match(lines[0], /积分余额/);
  assert.ok(
    lines[1].includes(
      '"tester","林,""小满""","未设置","普通用户",42,"0.825",1,5,"2026-11-17 00:30:00"',
    ),
  );
  assert.ok(lines[2].includes('"other","other","未设置","普通用户",0,"0.000",0,0,'));
  assert.ok(lines[3].includes('"admin","admin","未设置","管理员",0,'));
  assert.ok(!/password|token|session|Password123!/i.test(csv.text));
  for (const row of db.prepare('SELECT password FROM users').all())
    assert.ok(!csv.text.includes(row.password));
});
test('user export is not paginated and escapes formula-like nicknames', async (t) => {
  const { admin, db } = await fixture(t);
  const add = db.prepare('INSERT INTO users(username,name,password,created) VALUES(?,?,?,?)');
  for (let i = 0; i < 105; i++)
    add.run(
      `export_${i}`,
      i === 0 ? '=HYPERLINK("bad")' : '测试用户',
      'not-exported',
      '2026-11-16T00:00:00Z',
    );
  const csv = await admin.get('/api/admin/users/export').expect(200);
  assert.equal(csv.text.trimEnd().split('\r\n').length, 109);
  assert.ok(csv.text.includes('"\'=HYPERLINK(""bad"")"'));
  assert.ok(csv.text.includes('"export_104"'));
  assert.ok(!csv.text.includes('not-exported'));
});
test('CSV exports only authenticated owner data and includes UTF-8 headings', async (t) => {
  const { user, other } = await fixture(t);
  await post(user, '/api/trips', trip());
  const csv = await user.get('/api/export').expect(200);
  assert.match(csv.headers['content-type'], /text\/csv/);
  assert.match(csv.text, /0.825,82/);
  assert.match(csv.text, /共享电动自行车/);
  assert.ok(!(await other.get('/api/export')).text.includes('0.825'));
});
test('cross-site mutations are rejected and malformed JSON returns a controlled error', async (t) => {
  const { user } = await fixture(t);
  await user.post('/api/checkin').set('Origin', 'https://evil.example').send({}).expect(403);
  await user
    .post('/api/checkin')
    .set('Content-Type', 'application/json')
    .send('{invalid')
    .expect(400);
  await user.get('/api/unknown').expect(404);
});
test('SQLite transactions roll back and data survives reopening', () => {
  const dir = mkdtempSync(join(tmpdir(), 'green-travel-test-'));
  const file = join(dir, 'test.sqlite');
  let db = openDb(file, false);
  try {
    assert.throws(() =>
      transaction(db, () => {
        db.prepare('INSERT INTO users(username,name,password,created) VALUES(?,?,?,?)').run(
          'rollback',
          'test',
          hashPassword('12345678'),
          'today',
        );
        throw new Error('disk simulation');
      }),
    );
    assert.equal(db.prepare('SELECT COUNT(*) n FROM users').get().n, 0);
    db.prepare('INSERT INTO users(username,name,password,created) VALUES(?,?,?,?)').run(
      'saved',
      'saved',
      hashPassword('12345678'),
      'today',
    );
    db.close();
    db = openDb(file, false);
    assert.equal(db.prepare('SELECT username FROM users').get().username, 'saved');
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test('personal rank remains available outside the top 100', async (t) => {
  const { user, db } = await fixture(t);
  const hash = hashPassword('RankingTest!');
  transaction(db, () => {
    for (let i = 0; i < 101; i++) {
      const id = Number(
        db
          .prepare('INSERT INTO users(username,name,password,created) VALUES(?,?,?,?)')
          .run(`rank${i}`, `同行者${i}`, hash, new Date().toISOString()).lastInsertRowid,
      );
      db.prepare(
        'INSERT INTO trips(user_id,mode,km,date,grams,points,created) VALUES(?,?,?,?,?,?,?)',
      ).run(id, 'bicycle', i + 1, day(), (i + 1) * 180, 0, new Date().toISOString());
    }
  });
  const result = (await user.get('/api/leaderboard?period=all').expect(200)).body;
  assert.equal(result.rows.length, 100);
  assert.equal(result.mine.name, 'tester');
  assert.equal(result.mine.id, undefined); // Public ranking no longer exposes account IDs.
  assert.equal(result.mine.rank, 102);
});
test('leaderboard excludes last week from weekly results and groups by calendar dates', async (t) => {
  const { user, db } = await fixture(t);
  const previousWeek = shiftDay(weekStart(), -1);
  db.prepare(
    'INSERT INTO trips(user_id,mode,km,date,grams,points,created) VALUES(1,?,?,?,?,?,?)',
  ).run('running', 5, previousWeek, 900, 90, new Date().toISOString());
  const weekly = (await user.get('/api/leaderboard?period=week')).body;
  const all = (await user.get('/api/leaderboard?period=all')).body;
  assert.equal(weekly.mine.grams, 0);
  assert.equal(all.mine.grams, 900);
});
test('health endpoint is available without a login', async (t) => {
  const { app, db } = await fixture(t);
  const res = await request(app).get('/api/health').expect(200);
  assert.equal(res.body.application, 'green-travel');
  assert.equal(res.body.status, 'ready');
  assert.equal(res.body.networkMode, 'local');
  assert.equal(res.body.demoEnabled, true);
  const privateMode = await request(createApp(db, { demoEnabled: false }))
    .get('/api/health')
    .expect(200);
  assert.equal(privateMode.body.demoEnabled, false);
  const lan = await request(createApp(db, { networkMode: 'lan' }))
    .get('/api/health')
    .expect(200);
  assert.equal(lan.body.networkMode, 'lan');
});
test('weekly and monthly attendance can each be claimed once', async (t) => {
  const { user, db } = await fixture(t);
  const dates = new Set();
  for (const period of attendancePeriods()) {
    for (let d = period.start; d <= period.end; d = shiftDay(d, 1)) dates.add(d);
  }
  for (const d of dates) {
    db.prepare(
      'INSERT INTO trips(user_id,mode,km,date,grams,points,created) VALUES(1,?,?,?,?,?,?)',
    ).run('running', 1, d, 180, 0, new Date().toISOString());
  }
  for (const kind of ['weekly', 'monthly']) {
    await post(user, '/api/rewards', { kind }).expect(200);
    await post(user, '/api/rewards', { kind }).expect(409);
  }
  assert.equal((await user.get('/api/state')).body.user.points, 120);
});
test('failed order writes roll back stock and points and can be retried safely', async (t) => {
  const { user, db } = await fixture(t);
  await post(user, '/api/trips', trip());
  t.mock.method(console, 'error', () => {});
  db.exec(
    "CREATE TRIGGER fail_order BEFORE INSERT ON orders BEGIN SELECT RAISE(ABORT, 'simulated write failure'); END",
  );
  const key = randomUUID();
  const body = { productId: 1, quantity: 1, version: 1 };
  await post(user, '/api/orders', body, key).expect(500);
  const state = (await user.get('/api/state')).body;
  assert.equal(state.user.points, 82);
  assert.equal(state.products[0].stock, 2);
  assert.equal(state.orders.length, 0);
  assert.equal(state.ledger.length, 1);
  db.exec('DROP TRIGGER fail_order');
  await post(user, '/api/orders', body, key).expect(200);
  assert.equal((await user.get('/api/state')).body.user.points, 42);
});
