import assert from 'node:assert/strict';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { verifyPassword } from '../server/db.js';

const base = 'http://127.0.0.1:4173';
const health = await (await fetch(`${base}/api/health`)).json();
assert.equal(health.status, 'ready');
assert.equal((await fetch(`${base}/api/admin/users/export`)).status, 401);
const db = new DatabaseSync('/var/lib/green-travel/green-travel.sqlite', { readOnly: true });
try {
  for (const username of ['demo', 'admin', 'xiaoyu', 'zhou', 'sunny', 'chen']) {
    const user = db.prepare('SELECT password FROM users WHERE username=?').get(username);
    if (user) assert.equal(verifyPassword('Green2026!', user.password), false);
  }
} finally {
  db.close();
}
const credentials = '/root/green-travel-admin-initial.txt';
if (existsSync(credentials)) {
  const text = readFileSync(credentials, 'utf8');
  const username = /^Account: (.+)$/m.exec(text)?.[1];
  const password = /^Password: (.+)$/m.exec(text)?.[1];
  assert.ok(username && password);
  const login = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const headers = { Cookie: cookie };
  try {
    const state = await (await fetch(`${base}/api/state`, { headers })).json();
    assert.equal(state.user.role, 'admin');
    const exportResponse = await fetch(`${base}/api/admin/users/export`, { headers });
    assert.equal(exportResponse.status, 200);
    assert.match(exportResponse.headers.get('content-type'), /text\/csv/);
    const csv = await exportResponse.text();
    assert.ok(csv.includes('积分余额') && csv.includes('"admin"'));
    assert.ok(!csv.includes(password));
    const ranking = await fetch(`${base}/api/leaderboard?period=all`, { headers });
    assert.equal(ranking.status, 200);
    console.log(
      'Administrator login, user export and leaderboard verified; credentials were not printed.',
    );
  } finally {
    await fetch(`${base}/api/auth/logout`, { method: 'POST', headers, body: '{}' });
  }
}
console.log('Default-password protection, authentication and application health verified.');
if (process.argv.includes('--remove-test-key')) {
  const file = '/var/lib/green-preview/.ssh/authorized_keys';
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  writeFileSync(
    file,
    lines.filter((line) => line && !line.endsWith(' green-travel-preview-test')).join('\n') + '\n',
  );
  console.log('Temporary preview test key removed; user public key retained.');
}
