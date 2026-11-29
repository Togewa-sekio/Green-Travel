import { DatabaseSync } from 'node:sqlite';
import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  chmodSync,
  chownSync,
  unlinkSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { backupDatabase } from './server-backup.mjs';
import { hashPassword, verifyPassword, transaction } from '../server/db.js';

if (process.platform !== 'linux' || process.getuid() !== 0)
  throw new Error('Run as root on the Ubuntu server only.');
const publicKey = process.env.PREVIEW_PUBLIC_KEY;
const testKey = process.env.PREVIEW_TEST_PUBLIC_KEY;
function keyLine(value, comment) {
  const match = /^ssh-ed25519 ([A-Za-z0-9+/]+={0,2})(?: [^\r\n]*)?$/.exec(value || '');
  if (!match || Buffer.from(match[1], 'base64').length !== 51)
    throw new Error('Invalid Ed25519 public key.');
  return `restrict,port-forwarding,permitopen="127.0.0.1:4173",command="/usr/sbin/nologin" ssh-ed25519 ${match[1]} ${comment}`;
}
const userLine = keyLine(publicKey, 'green-travel-preview');
const testLine = testKey ? keyLine(testKey, 'green-travel-preview-test') : null;
const run = (file, args) =>
  execFileSync(file, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const database = '/var/lib/green-travel/green-travel.sqlite';
console.log(await backupDatabase(database, '/var/backups/green-travel'));

let account;
try {
  account = run('/usr/bin/getent', ['passwd', 'green-preview']);
} catch (e) {
  if (e.status !== 2) throw e;
}
if (!account) {
  run('/usr/sbin/useradd', [
    '--system',
    '--user-group',
    '--create-home',
    '--home-dir',
    '/var/lib/green-preview',
    '--shell',
    '/usr/sbin/nologin',
    'green-preview',
  ]);
  account = run('/usr/bin/getent', ['passwd', 'green-preview']);
}
const fields = account.trim().split(':');
if (fields[5] !== '/var/lib/green-preview' || fields[6] !== '/usr/sbin/nologin')
  throw new Error('Existing preview account has unexpected settings.');
const uid = Number(fields[2]),
  gid = Number(fields[3]);
const sshDirectory = '/var/lib/green-preview/.ssh';
mkdirSync(sshDirectory, { recursive: true, mode: 0o700 });
chownSync(sshDirectory, uid, gid);
chmodSync(sshDirectory, 0o700);
const authorized = `${sshDirectory}/authorized_keys`;
const oldKeys = existsSync(authorized) ? readFileSync(authorized, 'utf8') : '';
const retainedKeys = oldKeys
  .split(/\r?\n/)
  .filter((line) => line && !/ green-travel-preview(?:-test)?$/.test(line));
writeFileSync(
  authorized,
  [...retainedKeys, userLine, ...(testLine ? [testLine] : [])].join('\n') + '\n',
  { mode: 0o600 },
);
chownSync(authorized, uid, gid);
chmodSync(authorized, 0o600);

const sshConfig = '/etc/ssh/sshd_config';
const originalConfig = readFileSync(sshConfig, 'utf8');
const include = 'Include /etc/ssh/green-travel-preview.conf';
writeFileSync(
  '/etc/ssh/green-travel-preview.conf',
  `Match User green-preview
    AuthenticationMethods publickey
    PasswordAuthentication no
    KbdInteractiveAuthentication no
    AuthorizedKeysFile .ssh/authorized_keys
    AllowTcpForwarding local
    PermitOpen 127.0.0.1:4173
    PermitListen none
    AllowAgentForwarding no
    X11Forwarding no
    PermitTTY no
    PermitUserRC no
    ForceCommand /usr/sbin/nologin
Match all
`,
  { mode: 0o644 },
);
if (!originalConfig.split(/\r?\n/).some((line) => line.trim() === include)) {
  writeFileSync('/etc/ssh/sshd_config.before-green-travel', originalConfig, {
    flag: 'wx',
    mode: 0o600,
  });
  writeFileSync(
    sshConfig,
    `${originalConfig.trimEnd()}\n\n# Restricted Green Travel preview account\n${include}\n`,
  );
}
try {
  run('/usr/sbin/sshd', ['-t']);
  const effective = run('/usr/sbin/sshd', [
    '-T',
    '-C',
    'user=green-preview,host=preview-client,addr=203.0.113.1',
  ]);
  for (const setting of [
    'allowtcpforwarding local',
    'permitopen 127.0.0.1:4173',
    'forcecommand /usr/sbin/nologin',
  ]) {
    if (!effective.includes(setting))
      throw new Error(`SSH restriction did not take effect: ${setting}`);
  }
  run('/usr/bin/systemctl', ['reload', 'ssh']);
} catch (error) {
  writeFileSync(sshConfig, originalConfig);
  throw error;
}
console.log('Restricted preview account configured; root SSH settings unchanged.');

const db = new DatabaseSync(database);
const credentials = '/root/green-travel-admin-initial.txt';
let createdCredentials = false;
try {
  const originalTotals = db
    .prepare('SELECT COUNT(*) AS users,SUM(points) AS points,SUM(grams) AS grams FROM users')
    .get();
  const changed = transaction(db, () => {
    const names = [];
    for (const username of ['demo', 'admin', 'xiaoyu', 'zhou', 'sunny', 'chen']) {
      const user = db
        .prepare('SELECT id,username,password,role FROM users WHERE username=?')
        .get(username);
      if (!user || !verifyPassword('Green2026!', user.password)) continue;
      const password = randomBytes(24).toString('base64url');
      if (user.role === 'admin') {
        writeFileSync(
          credentials,
          `Account: ${user.username}\nPassword: ${password}\nChange this password after the first login. Do not publish this file.\n`,
          { flag: 'wx', mode: 0o600 },
        );
        createdCredentials = true;
      }
      db.prepare('UPDATE users SET password=? WHERE id=?').run(hashPassword(password), user.id);
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
      names.push(username);
    }
    const after = db
      .prepare('SELECT COUNT(*) AS users,SUM(points) AS points,SUM(grams) AS grams FROM users')
      .get();
    if (JSON.stringify(originalTotals) !== JSON.stringify(after))
      throw new Error('User balances changed unexpectedly.');
    return names;
  });
  console.log(
    `Published default passwords replaced for ${changed.length} accounts; all balances and trips preserved.`,
  );
  if (createdCredentials)
    console.log(
      `Administrator initial credentials saved only on server: ${credentials} (root-only).`,
    );
} catch (error) {
  if (createdCredentials) unlinkSync(credentials);
  throw error;
} finally {
  db.close();
}

mkdirSync('/etc/systemd/system/green-travel.service.d', { recursive: true });
writeFileSync(
  '/etc/systemd/system/green-travel.service.d/no-demo-seed.conf',
  '[Service]\nEnvironment=SEED_DEMO=false\n',
);
writeFileSync(
  '/etc/systemd/system/green-travel-backup.service',
  `[Unit]
Description=Verified Green Travel SQLite backup
After=green-travel.service
[Service]
Type=oneshot
ExecStart=/usr/bin/node /opt/green-travel/scripts/server-backup.mjs
Environment=DATA_FILE=/var/lib/green-travel/green-travel.sqlite
Environment=BACKUP_DIR=/var/backups/green-travel
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
ProtectHome=true
ProtectSystem=strict
ReadWritePaths=/var/backups/green-travel
`,
);
writeFileSync(
  '/etc/systemd/system/green-travel-backup.timer',
  `[Unit]
Description=Daily Green Travel backup
[Timer]
OnCalendar=*-*-* 03:30:00
Persistent=true
RandomizedDelaySec=300
[Install]
WantedBy=timers.target
`,
);
run('/usr/bin/chown', ['-R', 'root:root', '/opt/green-travel']);
run('/usr/bin/systemctl', ['daemon-reload']);
run('/usr/bin/systemctl', ['enable', '--now', 'green-travel-backup.timer']);
run('/usr/bin/systemctl', ['start', 'green-travel-backup.service']);
run('/usr/bin/systemctl', ['restart', 'green-travel']);
console.log('Daily verified backups enabled; app still listens only on 127.0.0.1:4173.');
