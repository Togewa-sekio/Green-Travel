import express from 'express';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { createApp } from './app.js';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const db = openDb(
  process.env.DATA_FILE || resolve(root, 'data/green-travel.sqlite'),
  process.env.SEED_DEMO !== 'false',
);
const app = createApp(db);
if (process.argv.includes('--production')) {
  app.use(express.static(resolve(root, 'dist')));
  app.get('/{*path}', (_req, res) => res.sendFile(resolve(root, 'dist/index.html')));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({ root, server: { middlewareMode: true }, appType: 'spa' });
  app.use(vite.middlewares);
}
const port = Number(process.env.PORT) || 4173;
const server = app.listen(port, '127.0.0.1', () =>
  console.log(`Green Travel: http://127.0.0.1:${port}`),
);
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
