import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openDb } from '../server/infrastructure/database.js';
import { createRepositories } from '../server/repositories/index.js';
import { createServices } from '../server/composition.js';
import { BusinessError } from '../server/domain/errors.js';

const now = '2026-11-25T04:00:00.000Z';
const journey = {
  mode: 'ebike',
  km: 5,
  startedAt: '2026-11-24T08:00',
  endedAt: '2026-11-24T08:30',
};
const purchase = { productId: 1, quantity: 1, version: 1 };
function fixture(t) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(now) });
  const db = openDb(':memory:', false);
  t.after(() => db.close());
  const r = createRepositories(db);
  r.accounts.create('service_user', '用户', 'unused-hash', now);
  r.accounts.create('service_other', '另一个用户', 'unused-hash', now);
  r.accounts.create('service_admin', '管理员', 'unused-hash', now);
  db.prepare("UPDATE users SET role='admin' WHERE id=3").run();
  r.shop.createProduct({
    name: '测试商品',
    description: '测试',
    price: 40,
    stock: 2,
    image: 'photo-1602143407151-7111542de6e8',
    category: '生活好物',
    active: true,
  });
  const services = createServices(db);
  function command(operation, body = {}, options = {}) {
    return services.commands.execute(operation, {
      actor: r.accounts.findById(options.uid || 1),
      body,
      params: options.params || {},
      key: options.key || randomUUID(),
      scope: options.scope || `/service/${operation}`,
    });
  }
  return { db, r, services, command };
}
function snapshot(f) {
  const { r, db } = f;
  return {
    points: r.wallet.balance(1),
    grams: r.accounts.findById(1).grams,
    ledger: r.wallet.list(1),
    products: r.shop.products(true),
    orders: r.shop.orders(1),
    audit: r.audit.recent(),
    requests: db.prepare('SELECT * FROM requests ORDER BY user_id,key').all(),
  };
}

test('service SQLite: submit, replay and fingerprint conflict execute one transaction each, with no nested BEGIN', (t) => {
  const f = fixture(t),
    { db, command, r } = f,
    trace = [];
  const exec = db.exec.bind(db);
  t.mock.method(db, 'exec', (sql) => {
    trace.push(sql);
    return exec(sql);
  });
  const key = randomUUID();
  const first = command('submitTrip', journey, { key, scope: '/api/trips' });
  assert.deepEqual(first, { id: 1, grams: 825, points: 82, capped: false });
  assert.deepEqual(command('submitTrip', journey, { key, scope: '/api/trips' }), first);
  assert.throws(
    () => command('submitTrip', { ...journey, km: 6 }, { key, scope: '/api/trips' }),
    (e) => e instanceof BusinessError && e.code === 'conflict',
  );
  assert.equal(r.travel.list(1).length, 1);
  assert.equal(r.wallet.balance(1), 82);
  assert.equal(r.wallet.list(1).length, 1);
  assert.deepEqual(trace, [
    'BEGIN IMMEDIATE',
    'COMMIT',
    'BEGIN IMMEDIATE',
    'COMMIT',
    'BEGIN IMMEDIATE',
    'ROLLBACK',
  ]);
});

test('service SQLite: redemption order-write failure rolls back stock, balance, ledger and idempotency result', (t) => {
  const f = fixture(t),
    { command, db } = f;
  command('submitTrip', journey);
  const before = snapshot(f),
    key = randomUUID();
  db.exec(
    "CREATE TRIGGER fail_order BEFORE INSERT ON orders BEGIN SELECT RAISE(ABORT,'order fault'); END",
  );
  assert.throws(() => command('redeem', purchase, { key }), /order fault/);
  assert.deepEqual(snapshot(f), before);
  db.exec('DROP TRIGGER fail_order');
  const saved = command('redeem', purchase, { key });
  assert.equal(f.r.wallet.balance(1), 42);
  assert.deepEqual(command('redeem', purchase, { key }), saved);
  assert.equal(f.r.shop.orders(1).length, 1);
});

test('service SQLite: cancellation refund-ledger failure restores order, stock, balance, audit and retry state', (t) => {
  const f = fixture(t),
    { command, db, r } = f;
  command('submitTrip', journey);
  const order = command('redeem', purchase),
    before = snapshot(f),
    key = randomUUID();
  db.exec(
    "CREATE TRIGGER fail_refund BEFORE INSERT ON ledger WHEN NEW.kind='refund' BEGIN SELECT RAISE(ABORT,'refund fault'); END",
  );
  assert.throws(
    () => command('cancelOrder', {}, { params: { id: order.id }, key }),
    /refund fault/,
  );
  assert.deepEqual(snapshot(f), before);
  db.exec('DROP TRIGGER fail_refund');
  command('cancelOrder', {}, { params: { id: order.id }, key });
  assert.equal(r.shop.orders(1)[0].status, 'cancelled');
  assert.equal(r.shop.product(1).stock, 2);
  assert.equal(r.wallet.balance(1), 82);
  assert.equal(r.audit.recent().length, 1);
  command('cancelOrder', {}, { params: { id: order.id }, key });
  assert.equal(r.wallet.list(1).filter((l) => l.kind === 'refund').length, 1);
});

test('service SQLite: final idempotency-save failure rolls back an otherwise completed refund', (t) => {
  const f = fixture(t),
    { command, db } = f;
  command('submitTrip', journey);
  const order = command('redeem', purchase),
    before = snapshot(f),
    key = randomUUID();
  db.exec(
    `CREATE TRIGGER fail_request BEFORE INSERT ON requests WHEN NEW.key='${key}' BEGIN SELECT RAISE(ABORT,'cache fault'); END`,
  );
  assert.throws(() => command('cancelOrder', {}, { params: { id: order.id }, key }), /cache fault/);
  assert.deepEqual(snapshot(f), before);
  db.exec('DROP TRIGGER fail_request');
  command('cancelOrder', {}, { params: { id: order.id }, key });
  assert.equal(f.r.wallet.balance(1), 82);
});

test('service SQLite: caller identity cannot cancel another owner or perform administrator actions', (t) => {
  const f = fixture(t),
    { command, r, services } = f;
  command('submitTrip', journey);
  const order = command('redeem', purchase),
    before = snapshot(f);
  assert.throws(
    () => command('cancelOrder', {}, { params: { id: order.id }, uid: 2 }),
    (e) => e.code === 'missing' && e.message === '找不到该订单',
  );
  assert.throws(
    () => command('verifyOrder', { code: order.code }, { uid: 2 }),
    (e) => e.code === 'forbidden',
  );
  assert.throws(
    () => services.queries.adminExport(r.accounts.findById(1)),
    (e) => e.code === 'forbidden',
  );
  assert.deepEqual(snapshot(f), before);
  command('verifyOrder', { code: order.code }, { uid: 3 });
  assert.equal(r.shop.orders(1)[0].status, 'completed');
  assert.throws(
    () => command('cancelOrder', {}, { params: { id: order.id } }),
    (e) => e.code === 'conflict',
  );
  assert.equal(r.wallet.balance(1), 42);
});

test('service SQLite: last-stock attempts share one database context and never oversell', async (t) => {
  const { command, r, db } = fixture(t);
  db.prepare('UPDATE products SET stock=1 WHERE id=1').run();
  command('submitTrip', journey);
  command('submitTrip', journey, { uid: 2 });
  const results = await Promise.allSettled([
    Promise.resolve().then(() => command('redeem', purchase)),
    Promise.resolve().then(() => command('redeem', purchase, { uid: 2 })),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(results.filter((r) => r.status === 'rejected').length, 1);
  assert.equal(r.shop.product(1).stock, 0);
  assert.equal(r.shop.orders(1).length + r.shop.orders(2).length, 1);
  assert.deepEqual(
    [r.wallet.balance(1), r.wallet.balance(2)].sort((a, b) => a - b),
    [42, 82],
  );
});

test('service SQLite: reward retries and cross-route conflicts preserve one check-in credit', (t) => {
  const { command, r } = fixture(t),
    key = randomUUID();
  assert.deepEqual(command('checkin', {}, { key, scope: '/api/checkin' }), { points: 2 });
  assert.deepEqual(command('checkin', {}, { key, scope: '/api/checkin' }), { points: 2 });
  assert.throws(
    () => command('checkin'),
    (e) => e.code === 'conflict',
  );
  assert.throws(
    () => command('submitTrip', journey, { key, scope: '/api/trips' }),
    (e) => e.code === 'conflict',
  );
  assert.equal(r.wallet.balance(1), 2);
  assert.equal(r.wallet.list(1).length, 1);
  assert.equal(r.travel.list(1).length, 0);
});
