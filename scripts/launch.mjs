import { existsSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { openBrowser as launchBrowser } from './open-browser.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const noOpen = process.argv.includes('--no-open');
const lan = process.argv.includes('--lan');
const host = lan ? '0.0.0.0' : '127.0.0.1';

async function isOurServer(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, {
      signal: AbortSignal.timeout(800),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data.application === 'green-travel' ? data : null;
  } catch {
    return null;
  }
}
async function available(port) {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once('error', () => resolve(false));
    probe.listen(port, host, () => probe.close(() => resolve(true)));
  });
}
async function openBrowser(url) {
  if (noOpen) return;
  try {
    const browser = await launchBrowser(url);
    console.log(`Opened in ${browser}. If no tab appears, paste this address: ${url}`);
  } catch (error) {
    console.error(`Browser could not open automatically: ${error.message}`);
    console.error(`The server is still available. Open this address manually: ${url}`);
  }
}
function run(file, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { cwd: root, stdio: 'inherit', windowsHide: true });
    child.on('error', reject);
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`Build failed (${code})`)),
    );
  });
}
let port;
for (let candidate = 4173; candidate <= 4183; candidate++) {
  const running = await isOurServer(candidate);
  if (running) {
    if ((running.networkMode || 'local') !== (lan ? 'lan' : 'local')) {
      console.error(
        'Green Travel is running in a different network mode. Run stop.cmd first, then choose start.cmd (local) or start-lan.cmd (trusted LAN).',
      );
      process.exit(1);
    }
    const url = `http://127.0.0.1:${candidate}`;
    console.log(`Green Travel is already running: ${url}`);
    await openBrowser(url);
    process.exit(0);
  }
  if (port === undefined && (await available(candidate))) port = candidate;
}
if (port === undefined)
  throw new Error('Ports 4173-4183 are occupied. Close an unused local service and try again.');
const buildFile = resolve(root, 'dist/index.html');
const sourceFiles = [
  'src/main.jsx',
  'src/api.js',
  'src/progress.jsx',
  'src/calendar.js',
  'src/style.css',
  'index.html',
  'vite.config.js',
  'package-lock.json',
];
if (
  !existsSync(buildFile) ||
  sourceFiles.some((file) => statSync(resolve(root, file)).mtimeMs > statSync(buildFile).mtimeMs)
) {
  console.log('Building Green Travel...');
  await run(process.execPath, [resolve(root, 'node_modules/vite/bin/vite.js'), 'build']);
}
const server = spawn(process.execPath, [resolve(root, 'server/index.js'), '--production'], {
  cwd: root,
  env: { ...process.env, PORT: String(port), HOST: host },
  stdio: 'inherit',
  windowsHide: true,
});
server.on('error', (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
const onExit = new Promise((resolve) =>
  server.once('exit', (code) => {
    process.exitCode = process.exitCode || code || 0;
    resolve();
  }),
);
let ready = false;
for (let i = 0; i < 100; i++) {
  if (server.exitCode !== null) break;
  if (await isOurServer(port)) {
    ready = true;
    break;
  }
  await new Promise((resolve) => setTimeout(resolve, 100));
}
if (ready) {
  console.log('Keep this window open. Press Ctrl+C to stop.');
  await openBrowser(`http://127.0.0.1:${port}`);
} else {
  console.error('Server did not start. Check the message above.');
  server.kill();
  process.exitCode = 1;
}
process.on('SIGINT', () => server.kill('SIGINT'));
process.on('SIGTERM', () => server.kill('SIGTERM'));
await onExit;
