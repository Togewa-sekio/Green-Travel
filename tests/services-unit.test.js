import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTravelService } from '../server/services/travel.js';
import { createShopService } from '../server/services/shop.js';
import { createCommandService } from '../server/services/commands.js';
import { createCommunityService } from '../server/services/community.js';
import { createCaptchaService } from '../server/services/captcha.js';
import { cappedTravelPoints } from '../server/domain/travel.js';
import { BusinessError } from '../server/domain/errors.js';

const actor = { id: 7, name: '测试用户', role: 'user' };
const body = { mode: 'ebike', km: 5, startedAt: '2026-11-24T08:00', endedAt: '2026-11-24T08:30' };

test('service unit: trip computation, capping and zero ledger work with plain values and repository ports', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-25T04:00:00Z') });
  const saved = [],
    ledger = [],
    badgeCalls = [];
  let balance = 999,
    grams = 0,
    used = 999;
  const repositories = {
    travel: {
      duplicate: () => null,
      overlapping: () => null,
      dailyPoints: () => used,
      create: (...args) => {
        saved.push(args);
        return { lastInsertRowid: BigInt(saved.length) };
      },
    },
    accounts: {
      addGrams: (_uid, amount) => {
        grams += amount;
      },
    },
    wallet: {
      increase: (_uid, n) => {
        balance += n;
      },
      balance: () => balance,
      append: (...args) => ledger.push(args),
    },
  };
  const service = createTravelService({ awardBadges: (r, uid) => badgeCalls.push([r, uid]) });
  assert.deepEqual(service.submit({ actor, body }, repositories), {
    id: 1,
    grams: 825,
    points: 1,
    capped: true,
  });
  assert.equal(balance, 1000);
  assert.equal(ledger[0][1], 1);
  assert.equal(ledger[0][4], 1000);
  used = 1000;
  assert.equal(service.submit({ actor, body }, repositories).points, 0);
  assert.equal(saved.length, 2);
  assert.equal(ledger.length, 1);
  assert.equal(grams, 1650);
  assert.equal(badgeCalls[0][0], repositories);
  assert.equal(badgeCalls[0][1], actor.id);
});

test('service unit: overlapping trips stop before any write; pure cap preserves boundary behavior', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-25T04:00:00Z') });
  let writes = 0;
  const service = createTravelService({ awardBadges: () => writes++ });
  const r = {
    travel: { duplicate: () => null, overlapping: () => ({ id: 1 }), create: () => writes++ },
  };
  assert.throws(
    () => service.submit({ actor, body }, r),
    (e) =>
      e instanceof BusinessError &&
      e.code === 'conflict' &&
      e.message === '出行时间与已有记录重叠，请核对出发和结束时间',
  );
  assert.equal(writes, 0);
  assert.deepEqual(
    [
      cappedTravelPoints(82, 0),
      cappedTravelPoints(82, 999),
      cappedTravelPoints(82, 1000),
      cappedTravelPoints(82, 1001),
    ],
    [82, 1, 0, 0],
  );
});

test('service unit: redemption eligibility failures perform no writes and preserve error precedence', () => {
  const service = createShopService({
    orderCode: () => {
      throw new Error('should not create a code');
    },
  });
  for (const [product, balance, message] of [
    [null, 100, '商品已下架'],
    [{ active: 0 }, 100, '商品已下架'],
    [{ active: 1, version: 2 }, 100, '商品信息已更新，请刷新后再兑换'],
    [{ active: 1, version: 1, stock: 0 }, 100, '商品库存不足'],
    [{ active: 1, version: 1, stock: 1, price: 40 }, 39, '积分不足，继续绿色出行吧'],
  ]) {
    let writes = 0;
    const r = {
      shop: { product: () => product, decreaseStock: () => writes++ },
      wallet: { balance: () => balance },
    };
    assert.throws(
      () => service.redeem({ actor, body: { productId: 1, quantity: 1, version: 1 } }, r),
      (e) => e instanceof BusinessError && e.message === message,
    );
    assert.equal(writes, 0);
  }
});

test('service unit: cancellation refunds historical snapshot; verification rejects non-administrators', () => {
  const events = [],
    order = { id: 2, product_id: 1, status: 'pending', price: 40, quantity: 2, name: '旧商品' };
  const r = {
    shop: {
      ownedOrder: () => order,
      cancel: () => events.push('cancel'),
      increaseStock: (_id, n) => events.push(['stock', n]),
    },
    audit: { append: () => events.push('audit') },
    wallet: {
      increase: (_id, n) => events.push(['points', n]),
      balance: () => 100,
      append: () => events.push('ledger'),
    },
  };
  const service = createShopService({ orderCode: () => '' });
  assert.deepEqual(service.cancel({ actor, params: { id: 2 } }, r), { ok: true });
  assert.deepEqual(events, ['cancel', 'audit', ['stock', 2], ['points', 80], 'ledger']);
  assert.throws(
    () => service.verify({ actor, body: { code: 'ANY' } }, {}),
    (e) => e.code === 'forbidden',
  );
});

test('service unit: idempotent command checks, mutation and result save receive one transaction scope', () => {
  const events = [],
    r = {
      requests: {
        find: () => {
          events.push('lookup');
          return null;
        },
        save: () => events.push('save'),
      },
    };
  const commands = createCommandService({
    unitOfWork: {
      run: (fn) => {
        events.push('begin');
        const result = fn(r);
        events.push('commit');
        return result;
      },
    },
    digest: (x) => x,
    operations: {
      example: (input, scope) => {
        assert.equal(scope, r);
        assert.equal(input.actor, actor);
        events.push('mutation');
        return { ok: true };
      },
    },
  });
  assert.deepEqual(
    commands.execute('example', { actor, scope: '/example', key: 'request-1', body: {} }),
    { ok: true },
  );
  assert.deepEqual(events, ['begin', 'lookup', 'mutation', 'save', 'commit']);
});

test('service unit: reporting never deletes content; review authorization precedes persistence', () => {
  let deletes = 0;
  const service = createCommunityService();
  const r = {
    community: {
      post: () => ({ id: 3, user_id: 9, content: '内容' }),
      existingReport: () => null,
      createReport: () => ({ lastInsertRowid: 1n }),
      deletePost: () => deletes++,
    },
  };
  assert.deepEqual(service.report({ actor, body: { reason: '需要核实' }, params: { id: 3 } }, r), {
    id: 1,
  });
  assert.equal(deletes, 0);
  assert.throws(
    () => service.review({ actor, body: { action: 'remove', note: '测试' }, params: { id: 1 } }, r),
    (e) => e.code === 'forbidden',
  );
});

test('service unit: captcha capacity and one-time verification are testable without cookies or HTTP', () => {
  const store = new Map();
  let full = true;
  const service = createCaptchaService({
    repository: {
      removeExpired: () => {},
      remove: (id) => store.delete(id),
      size: () => (full ? 1000 : store.size),
      save: (id, val) => store.set(id, val),
      find: (id) => store.get(id),
    },
    generate: () => ({ id: 'id', answer: 'ABCDE', image: 'image' }),
    hash: (x) => x,
    equal: (a, b) => a === b,
  });
  assert.throws(
    () => service.issue(),
    (e) => e.code === 'capacity',
  );
  full = false;
  assert.equal(service.issue().image, 'image');
  service.verify('id', 'abcde');
  assert.throws(
    () => service.verify('id', 'ABCDE'),
    (e) => e.code === 'invalid',
  );
});
