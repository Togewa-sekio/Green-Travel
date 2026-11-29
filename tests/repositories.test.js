import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../server/infrastructure/database.js';
import { createRepositories } from '../server/repositories/index.js';
import { createUnitOfWork } from '../server/infrastructure/unit-of-work.js';

const now = '2026-11-25T04:00:00.000Z';
function fixture(t) {
  const db = openDb(':memory:', false);
  t.after(() => db.close());
  const r = createRepositories(db);
  r.accounts.create('repo_user', '用户', 'test-only-hash', now);
  r.accounts.create('repo_other', '另一用户', 'test-only-hash', now);
  return { db, r, uow: createUnitOfWork(db, r) };
}
const trip = (startedAt = '2026-11-24T08:00', endedAt = '2026-11-24T08:30') => ({
  mode: 'ebike',
  km: 5,
  startedAt,
  endedAt,
});
const product = {
  name: '商品',
  description: '测试',
  price: 40,
  stock: 2,
  category: '生活好物',
  image: 'photo-1602143407151-7111542de6e8',
  active: true,
};

test('repository SQLite: case-insensitive accounts and hashed-session lookup preserve expiry semantics', (t) => {
  const { r } = fixture(t);
  assert.equal(r.accounts.findByUsername('REPO_USER').id, 1);
  r.sessions.create('hashed-token', 1, 100);
  assert.equal(r.sessions.findActive('hashed-token', 99).user_id, 1);
  assert.equal(r.sessions.findActive('hashed-token', 100), undefined);
  r.accounts.updateRanking(1, false);
  assert.equal(r.accounts.findById(1).ranking_enabled, 0);
  r.sessions.removeForUser(1);
  assert.equal(r.sessions.findActive('hashed-token', 1), undefined);
});

test('repository SQLite: duplicate, all overlap shapes, adjacent times and owner isolation are queried correctly', (t) => {
  const { r } = fixture(t);
  r.travel.create(1, trip(), '2026-11-24', 825, 82, now);
  assert.ok(r.travel.duplicate(1, '2026-11-24T08:00', '2026-11-24T08:30'));
  for (const [a, b] of [
    ['07:50', '08:10'],
    ['08:10', '08:40'],
    ['08:05', '08:25'],
    ['07:50', '08:40'],
  ])
    assert.ok(r.travel.overlapping(1, `2026-11-24T${a}`, `2026-11-24T${b}`));
  assert.equal(r.travel.overlapping(1, '2026-11-24T08:30', '2026-11-24T09:00'), undefined);
  assert.equal(r.travel.duplicate(2, '2026-11-24T08:00', '2026-11-24T08:30'), undefined);
  assert.equal(r.travel.dailyPoints(1, '2026-11-24'), 82);
  assert.equal(r.travel.dailyPoints(1, '2026-11-23'), 0);
  assert.equal(r.travel.list(2).length, 0);
});

test('repository SQLite: repositories share uncommitted writes and never commit independently', (t) => {
  const { db, r, uow } = fixture(t);
  let observer;
  assert.throws(
    () =>
      uow.run((scope) => {
        assert.equal(scope, r);
        r.wallet.increase(1, 82);
        assert.equal(r.accounts.findById(1).points, 82);
        r.wallet.append(1, 82, 'travel', '测试', 82, now);
        r.requests.save(1, 'test-key', 'fingerprint', '{}');
        observer = { balance: r.wallet.balance(1), rows: r.wallet.list(1).length };
        throw new Error('rollback');
      }),
    /rollback/,
  );
  assert.deepEqual(observer, { balance: 82, rows: 1 });
  assert.equal(r.wallet.balance(1), 0);
  assert.equal(r.wallet.list(1).length, 0);
  assert.equal(r.requests.find(1, 'test-key'), undefined);
  assert.equal(db.isTransaction, false);
});

test('repository SQLite: order snapshots, stock versions, ownership and balance constraints persist', (t) => {
  const { r } = fixture(t);
  r.shop.createProduct(product);
  const p = r.shop.product(1);
  r.shop.createOrder(1, p, 1, 'CODE', now);
  r.shop.decreaseStock(1, 1);
  assert.equal(r.shop.product(1).stock, 1);
  assert.equal(r.shop.product(1).version, 2);
  assert.equal(
    r.shop.updateProduct(1, { ...product, name: '新名称', price: 90, version: 1 }).changes,
    0,
  );
  assert.equal(
    r.shop.updateProduct(1, { ...product, name: '新名称', price: 90, version: 2 }).changes,
    1,
  );
  assert.equal(r.shop.ownedOrder(1, 2), undefined);
  assert.equal(r.shop.orders(1)[0].name, '商品');
  assert.equal(r.shop.orders(1)[0].price, 40);
  assert.throws(() => r.wallet.increase(1, -1), /CHECK/);
  assert.throws(() => r.shop.decreaseStock(1, 99), /CHECK/);
});

test('repository SQLite: growth boundaries exclude unknown timestamps and public ranking respects opt-out', (t) => {
  const { db, r } = fixture(t);
  r.travel.create(1, trip(), '2026-11-24', 825, 82, now);
  r.travel.create(1, trip('2026-11-24T09:00', '2026-11-24T09:30'), '2026-11-24', 825, 82, now);
  db.prepare(
    'INSERT INTO trips(user_id,mode,km,date,grams,points,created) VALUES(?,?,?,?,?,?,?)',
  ).run(1, 'ebike', 5, '2026-11-24', 825, 0, now);
  assert.equal(r.growth.challengeGrams(1, '2026-11-24T08:00', '2026-11-24T09:00'), 825);
  assert.equal(r.growth.weeklyGrams(1, '2026-11-24', '2026-11-24'), 2475);
  r.growth.awardBadge(1, 'first_trip', now);
  r.growth.awardBadge(1, 'first_trip', '2026-11-26');
  assert.equal(r.growth.badges(1).length, 1);
  assert.equal(r.growth.badges(1)[0].awarded_at, now);
  r.accounts.updateRanking(1, false);
  assert.equal(r.travel.publicRanking('2026-11-01', '2026-11-30').length, 1);
  assert.equal(r.travel.ownRanking(1, '2026-11-01', '2026-11-30'), undefined);
});

test('repository SQLite: deleting a reported post cascades likes while preserving report snapshot', (t) => {
  const { r } = fixture(t);
  const id = Number(r.community.createPost(1, '快照内容', now).lastInsertRowid);
  r.community.like(2, id);
  r.community.createReport(id, 2, '快照内容', '请审核', now);
  r.community.deletePost(id);
  assert.equal(r.community.post(id), undefined);
  assert.equal(r.community.report(1).content_snapshot, '快照内容');
  const next = Number(r.community.createPost(1, '新内容', now).lastInsertRowid);
  assert.notEqual(next, id);
  assert.equal(r.community.posts(2)[0].likes, 0);
});

test('repository SQLite file: commit survives reopen; failed cross-repository writes do not', () => {
  const dir = mkdtempSync(join(tmpdir(), 'green-repository-')),
    file = join(dir, 'temporary.sqlite');
  let db;
  try {
    db = openDb(file, false);
    let r = createRepositories(db),
      uow = createUnitOfWork(db, r);
    r.accounts.create('persist', '持久化', 'test-only-hash', now);
    uow.run((scope) => {
      scope.wallet.increase(1, 82);
      scope.wallet.append(1, 82, 'travel', '成功', 82, now);
    });
    assert.throws(
      () =>
        uow.run((scope) => {
          scope.wallet.increase(1, 100);
          scope.requests.save(1, 'retry-key', 'fingerprint', '{}');
          throw new Error('fault');
        }),
      /fault/,
    );
    db.close();
    db = openDb(file, false);
    r = createRepositories(db);
    assert.equal(r.wallet.balance(1), 82);
    assert.equal(r.wallet.list(1).length, 1);
    assert.equal(r.requests.find(1, 'retry-key'), undefined);
  } finally {
    db?.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
