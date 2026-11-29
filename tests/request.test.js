import { test } from 'node:test';
import assert from 'node:assert/strict';
import { api } from '../src/api.js';

function browser(t) {
  const memory = new Map();
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (key) => memory.get(key) || null,
      setItem: (key, val) => memory.set(key, val),
      removeItem: (key) => memory.delete(key),
    },
  });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: new EventTarget() });
  t.after(() => {
    if (originalStorage) Object.defineProperty(globalThis, 'sessionStorage', originalStorage);
    else delete globalThis.sessionStorage;
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else delete globalThis.window;
  });
  return memory;
}

test('request: timeout covers response body, preserves retry key and reports unknown outcome', async (t) => {
  const memory = browser(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let signal;
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    signal = options.signal;
    return {
      json: () =>
        new Promise((_resolve, reject) =>
          signal.addEventListener('abort', () => reject(new Error('aborted'))),
        ),
    };
  });
  const result = api('/api/trips', { km: 5 });
  const rejected = assert.rejects(result, /请求超时.*尚未确认/);
  await Promise.resolve();
  t.mock.timers.tick(15000);
  await rejected;
  assert.equal(signal.aborted, true);
  assert.equal(memory.size, 1);
  const saved = [...memory.values()][0];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    assert.equal(options.headers['Idempotency-Key'], saved);
    return { ok: true, status: 200, json: async () => ({ points: 82 }) };
  });
  assert.equal((await api('/api/trips', { km: 5 })).points, 82);
  assert.equal(memory.size, 0);
});

test('request: network and server failures retain key while definitive validation failures clear it', async (t) => {
  const memory = browser(t);
  t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('disconnected');
  });
  await assert.rejects(api('/api/checkin', {}), /操作结果尚未确认/);
  assert.equal(memory.size, 1);
  const key = [...memory.values()][0];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    assert.equal(options.headers['Idempotency-Key'], key);
    return { ok: false, status: 500, json: async () => ({ error: '保存失败' }) };
  });
  await assert.rejects(api('/api/checkin', {}), /保存失败/);
  assert.equal(memory.size, 1);
  t.mock.method(globalThis, 'fetch', async () => ({
    ok: false,
    status: 409,
    json: async () => ({ error: '今天已签到' }),
  }));
  await assert.rejects(api('/api/checkin', {}), /今天已签到/);
  assert.equal(memory.size, 0);
});

test('request: authentication expiry triggers logout event and completed requests cancel timeout', async (t) => {
  browser(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let expired = 0,
    signal;
  window.addEventListener('auth-expired', () => expired++);
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    signal = options.signal;
    return { ok: false, status: 401, json: async () => ({ error: '请先登录' }) };
  });
  await assert.rejects(api('/api/state'), /请先登录/);
  assert.equal(expired, 1);
  t.mock.timers.tick(20000);
  assert.equal(signal.aborted, false);
  await assert.rejects(api('/api/auth/login', {}), /请先登录/);
  assert.equal(expired, 1);
});
