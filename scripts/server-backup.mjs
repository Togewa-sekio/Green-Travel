import { DatabaseSync, backup } from 'node:sqlite';
import { existsSync, mkdirSync, chmodSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomBytes } from 'node:crypto';

export async function backupDatabase(source, directory) {
  if (!existsSync(source))
    throw new Error('Database not found; refusing to create an empty backup.');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const stamp = new Date()
    .toISOString()
    .replaceAll('-', '')
    .replaceAll(':', '')
    .replace(/\.\d{3}Z$/, 'Z');
  const destination = join(
    directory,
    `green-travel-${stamp}-${randomBytes(4).toString('hex')}.sqlite`,
  );
  const db = new DatabaseSync(source, { readOnly: true });
  try {
    await backup(db, destination);
    chmodSync(destination, 0o600);
  } finally {
    db.close();
  }
  const check = new DatabaseSync(destination);
  try {
    // A portable snapshot must not depend on companion WAL/SHM files.
    check.exec('PRAGMA journal_mode=DELETE');
    const result = check.prepare('PRAGMA quick_check').get();
    if (result.quick_check !== 'ok') throw new Error('Backup integrity check failed.');
  } finally {
    check.close();
  }
  return destination;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const saved = await backupDatabase(
    process.env.DATA_FILE || '/var/lib/green-travel/green-travel.sqlite',
    process.env.BACKUP_DIR || '/var/backups/green-travel',
  );
  console.log(`Database backup verified: ${saved}`);
}
