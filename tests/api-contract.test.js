import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createApp } from '../server/app.js';

// The method/path pairs below are the existing public surface, not newly
// invented endpoints. Integration tests continue to verify their behavior.
test('HTTP compatibility: all 32 existing method/path pairs remain registered exactly once', () => {
  const db = openDb(':memory:', false);
  try {
    const app = createApp(db);
    const actual = app.router.stack
      .filter((layer) => layer.route)
      .flatMap((layer) =>
        Object.keys(layer.route.methods).map(
          (method) => `${method.toUpperCase()} ${layer.route.path}`,
        ),
      )
      .sort();
    const expected = `GET /api/admin/overview
GET /api/admin/reports
GET /api/admin/users/export
GET /api/auth/captcha
GET /api/export
GET /api/growth
GET /api/health
GET /api/leaderboard
GET /api/state
POST /api/admin/challenges
POST /api/admin/products
POST /api/admin/products/:id
POST /api/admin/reports/:id/review
POST /api/admin/verify
POST /api/auth/login
POST /api/auth/logout
POST /api/auth/register
POST /api/challenges/:id/claim
POST /api/challenges/:id/join
POST /api/checkin
POST /api/goals
POST /api/orders
POST /api/orders/:id/cancel
POST /api/password
POST /api/posts
POST /api/posts/:id/delete
POST /api/posts/:id/like
POST /api/posts/:id/report
POST /api/profile
POST /api/ranking-preference
POST /api/rewards
POST /api/trips`
      .split('\n')
      .sort();
    assert.deepEqual(actual, expected);
  } finally {
    db.close();
  }
});
