import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { backupDatabase } from '../scripts/server-backup.mjs';

test('online SQLite backup includes live WAL changes and leaves source data intact', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'green-online-backup-'));
  const source = join(dir, 'live.sqlite');
  const db = new DatabaseSync(source);
  try {
    db.exec(
      'PRAGMA journal_mode=WAL; CREATE TABLE sample(id INTEGER PRIMARY KEY,points INTEGER); INSERT INTO sample VALUES(1,82)',
    );
    const copy = await backupDatabase(source, join(dir, 'backups'));
    const check = new DatabaseSync(copy, { readOnly: true });
    try {
      assert.equal(check.prepare('SELECT points FROM sample').get().points, 82);
    } finally {
      check.close();
    }
    db.exec('UPDATE sample SET points=100 WHERE id=1');
    await backupDatabase(source, join(dir, 'backups'));
    assert.equal(readdirSync(join(dir, 'backups')).length, 2);
    assert.equal(db.prepare('SELECT points FROM sample').get().points, 100);
    await assert.rejects(
      backupDatabase(join(dir, 'missing.sqlite'), join(dir, 'backups')),
      /Database not found/,
    );
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
