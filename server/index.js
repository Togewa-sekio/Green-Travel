import express from 'express';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { networkInterfaces } from 'node:os';
import { openDb } from './infrastructure/database.js';
import { createServices } from './composition.js';
import { createHttpApp } from './http/app.js';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const db = openDb(
  process.env.DATA_FILE || resolve(root, 'data/green-travel.sqlite'),
  process.env.SEED_DEMO !== 'false',
);
const host = process.env.HOST || '127.0.0.1';
if (!['127.0.0.1', '0.0.0.0'].includes(host)) throw new Error('HOST must be 127.0.0.1 or 0.0.0.0');
const services = createServices(db);
const app = createHttpApp(services, {
  networkMode: host === '0.0.0.0' ? 'lan' : 'local',
  demoEnabled: process.env.SEED_DEMO !== 'false',
});
if (process.argv.includes('--production')) {
  app.use(express.static(resolve(root, 'dist')));
  app.get('/{*path}', (_req, res) => res.sendFile(resolve(root, 'dist/index.html')));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({ root, server: { middlewareMode: true }, appType: 'spa' });
  app.use(vite.middlewares);
}
const port = Number(process.env.PORT) || 4173;
const server = app.listen(port, host, () => {
  console.log(`Green Travel: http://127.0.0.1:${port}`);
  if (host === '0.0.0.0') {
    console.log(
      'LAN mode: trusted networks only. HTTP is not encrypted. No router port forwarding.',
    );
    for (const entries of Object.values(networkInterfaces()))
      for (const entry of entries || []) {
        if (entry.family === 'IPv4' && !entry.internal)
          console.log(`Network address: http://${entry.address}:${port}`);
      }
  }
});
server.on('error', (e) => {
  console.error(
    e.code === 'EADDRINUSE' ? `Port ${port} is occupied. Set PORT to a different number.` : e,
  );
  db.close();
  process.exit(1);
});
function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
