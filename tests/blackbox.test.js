import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  blackboxFixture,
  submit,
  journey,
  publicState,
  assertUnchanged,
} from './helpers/blackbox-fixture.js';

// Expected values come from the published requirements, not production helpers.
for (const [mode, grams, points] of [
  ['running', 900, 90],
  ['bicycle', 900, 90],
  ['bus', 500, 50],
  ['shared_bike', 900, 90],
  ['ebike', 825, 82],
]) {
  test(`BB01-${mode}: 5 km uses the specified factor and server recomputes credits`, async (t) => {
    const { user } = await blackboxFixture(t);
    const result = (
      await submit(
        user,
        '/api/trips',
        journey({
          mode,
          grams: 999999,
          points: 999999,
        }),
      ).expect(200)
    ).body;
    assert.equal(result.grams, grams);
    assert.equal(result.points, points);
    const state = await publicState(user);
    assert.equal(state.user.grams, grams);
    assert.equal(state.user.points, points);
    assert.equal(state.trips.length, 1);
    assert.equal(state.ledger.length, 1);
    assert.equal(state.ledger[0].amount, points);
  });
}

test('BB02: rounding to grams happens before flooring points; tiny trips remain valid', async (t) => {
  const { user } = await blackboxFixture(t);
  // 0.06 * 0.165 = 0.0099 kg -> 0.010 kg -> 1 point, not 0.
  assert.equal(
    (await submit(user, '/api/trips', journey({ km: 0.06 })).expect(200)).body.points,
    1,
  );
  const tiny = (
    await submit(
      user,
      '/api/trips',
      journey({
        mode: 'shared_bike',
        km: 0.03,
        startedAt: '2026-11-23T09:00',
        endedAt: '2026-11-23T09:01',
      }),
    ).expect(200)
  ).body;
  assert.equal(tiny.grams, 5);
  assert.equal(tiny.points, 0);
  assert.equal((await publicState(user)).trips.length, 2);
});

test('BB03: invalid equivalence classes are rejected without changing data', async (t) => {
  const { user } = await blackboxFixture(t);
  const before = await publicState(user);
  for (const changes of [
    { km: -1 },
    { km: 0 },
    { km: 200.01 },
    { km: 1.001 },
    { km: '5' },
    { mode: 'car' },
    { startedAt: undefined },
    { endedAt: undefined },
    { startedAt: '2026-02-30T08:00' },
    { endedAt: '2026-11-23T24:00' },
    { startedAt: '2026-11-23T08:00:30' },
    { endedAt: '2026-11-23T08:00' },
    { endedAt: '2026-11-23T07:59' },
  ]) {
    const result = await submit(user, '/api/trips', journey(changes)).expect(400);
    assert.equal(typeof result.body.error, 'string');
    assertUnchanged(before, await publicState(user));
  }
});

test('BB04: distance upper boundary 200 km is accepted', async (t) => {
  const { user } = await blackboxFixture(t);
  const result = (await submit(user, '/api/trips', journey({ km: 200 })).expect(200)).body;
  assert.equal(result.grams, 33000);
  assert.equal(result.points, 1000);
});

test('BB05: seven-day backfill and the exact current minute have explicit boundaries', async (t) => {
  const { user } = await blackboxFixture(t);
  await submit(
    user,
    '/api/trips',
    journey({
      startedAt: '2026-11-17T00:00',
      endedAt: '2026-11-17T00:01',
    }),
  ).expect(200);
  const before = await publicState(user);
  for (const changes of [
    { startedAt: '2026-11-16T23:59', endedAt: '2026-11-17T00:00' },
    { startedAt: '2026-11-24T11:59', endedAt: '2026-11-24T12:01' },
  ]) {
    await submit(user, '/api/trips', journey(changes)).expect(400);
    assertUnchanged(before, await publicState(user));
  }
  await submit(
    user,
    '/api/trips',
    journey({
      startedAt: '2026-11-24T11:59',
      endedAt: '2026-11-24T12:00',
    }),
  ).expect(200);
});

test('BB06: duplicate and every overlap shape fail; adjacent and return journeys succeed', async (t) => {
  const { user } = await blackboxFixture(t);
  await submit(user, '/api/trips', journey()).expect(200);
  const before = await publicState(user);
  for (const [start, end] of [
    ['08:00', '08:30'],
    ['08:05', '08:25'],
    ['07:50', '08:10'],
    ['08:20', '08:40'],
    ['07:50', '08:40'],
  ]) {
    await submit(
      user,
      '/api/trips',
      journey({
        mode: 'bus',
        km: 6,
        startedAt: `2026-11-23T${start}`,
        endedAt: `2026-11-23T${end}`,
      }),
    ).expect(409);
    assertUnchanged(before, await publicState(user));
  }
  for (const [start, end] of [
    ['07:30', '08:00'],
    ['08:30', '09:00'],
    ['18:00', '18:30'],
  ]) {
    await submit(
      user,
      '/api/trips',
      journey({
        startedAt: `2026-11-23T${start}`,
        endedAt: `2026-11-23T${end}`,
      }),
    ).expect(200);
  }
  assert.equal((await publicState(user)).trips.length, 4);
});

test('BB07: 999 -> 1000 -> 1000 cap preserves carbon; check-in and other dates are independent', async (t) => {
  const { user } = await blackboxFixture(t);
  const first = (
    await submit(user, '/api/trips', journey({ mode: 'bicycle', km: 55.5 })).expect(200)
  ).body;
  assert.equal(first.points, 999);
  assert.equal(first.capped, false);
  const second = (
    await submit(
      user,
      '/api/trips',
      journey({
        startedAt: '2026-11-23T09:00',
        endedAt: '2026-11-23T09:30',
      }),
    ).expect(200)
  ).body;
  assert.equal(second.points, 1);
  assert.equal(second.capped, true);
  const third = (
    await submit(
      user,
      '/api/trips',
      journey({
        startedAt: '2026-11-23T10:00',
        endedAt: '2026-11-23T10:30',
      }),
    ).expect(200)
  ).body;
  assert.equal(third.points, 0);
  assert.equal(third.grams, 825);
  assert.equal(third.capped, true);
  const otherDay = (
    await submit(
      user,
      '/api/trips',
      journey({
        startedAt: '2026-11-22T08:00',
        endedAt: '2026-11-22T08:30',
      }),
    ).expect(200)
  ).body;
  assert.equal(otherDay.points, 82);
  await submit(user, '/api/checkin').expect(200);
  const state = await publicState(user);
  assert.equal(state.user.points, 1084);
  assert.equal(state.user.grams, 12465);
  assert.equal(state.trips.length, 4);
  assert.equal(
    state.ledger.reduce((sum, row) => sum + row.amount, 0),
    1084,
  );
});

test('BB08: cross-midnight trip belongs to departure day in records, ranking and CSV', async (t) => {
  const { user } = await blackboxFixture(t);
  await submit(
    user,
    '/api/trips',
    journey({
      startedAt: '2026-11-22T23:30',
      endedAt: '2026-11-23T00:30',
    }),
  ).expect(200);
  const state = await publicState(user);
  assert.equal(state.trips[0].date, '2026-11-22');
  const weekly = (await user.get('/api/leaderboard?period=week').expect(200)).body;
  assert.equal(weekly.start, '2026-11-23');
  assert.equal(weekly.mine.grams, 0);
  assert.equal((await user.get('/api/leaderboard?period=month').expect(200)).body.mine.grams, 825);
  const csv = await user.get('/api/export').expect(200);
  assert.ok(
    csv.text.includes('2026-11-22,共享电动自行车,5,0.825,82,2026-11-22 23:30,2026-11-23 00:30'),
  );
});

test('BB09: retry credits once; changing the body under the same key is rejected', async (t) => {
  const { user } = await blackboxFixture(t);
  const key = randomUUID();
  const result = (await submit(user, '/api/trips', journey(), key).expect(200)).body;
  const before = await publicState(user);
  assert.deepEqual((await submit(user, '/api/trips', journey(), key).expect(200)).body, result);
  await submit(user, '/api/trips', journey({ km: 6 }), key).expect(409);
  assertUnchanged(before, await publicState(user));
});

test('BB10: check-in cannot substitute for travel attendance or be credited twice', async (t) => {
  const { user } = await blackboxFixture(t);
  assert.equal((await submit(user, '/api/checkin').expect(200)).body.points, 2);
  const before = await publicState(user);
  await submit(user, '/api/checkin').expect(409);
  for (const kind of ['weekly', 'monthly']) {
    await submit(user, '/api/rewards', { kind }).expect(409);
  }
  const after = await publicState(user);
  assertUnchanged(before, after);
  assert.equal(after.trips.length, 0);
  assert.ok(after.attendance.every((period) => period.count === 0 && !period.eligible));
});

test('BB11: guests are denied, users are isolated, and export needs administrator permission', async (t) => {
  const { user, guest, other } = await blackboxFixture(t);
  await guest.get('/api/state').expect(401);
  await guest.get('/api/export').expect(401);
  await submit(guest, '/api/trips', journey()).expect(401);
  await other
    .post('/api/auth/register')
    .send({
      username: 'another_user',
      name: '另一用户',
      password: 'TestOnly2026!',
    })
    .expect(201);
  await submit(user, '/api/trips', journey()).expect(200);
  assert.equal((await publicState(other)).trips.length, 0);
  await submit(other, '/api/trips', journey()).expect(200);
  assert.equal((await publicState(user)).trips.length, 1);
  await user.get('/api/admin/users/export').expect(403);
  await user.post('/api/auth/logout').send({}).expect(200);
  await user.get('/api/state').expect(401);
});

test('BB12: repeated likes and unlikes do not accumulate or become negative', async (t) => {
  const { user } = await blackboxFixture(t);
  const { id } = (await submit(user, '/api/posts', { content: '今天步行去学校。' }).expect(200))
    .body;
  for (const liked of [true, true, false, false]) {
    await submit(user, `/api/posts/${id}/like`, { liked }).expect(200);
    const post = (await publicState(user)).posts.find((entry) => entry.id === id);
    assert.equal(post.likes, liked ? 1 : 0);
    assert.equal(Boolean(post.liked), liked);
  }
});
