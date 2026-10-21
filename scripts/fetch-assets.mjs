import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const target = resolve(dirname(fileURLToPath(import.meta.url)), '../public/images');
mkdirSync(target, { recursive: true });
const sources = [
  ['photo-1541625602330-2277b4c46182', 'photo-1471506480208-91b3a4cc78be', 1600],
  ['photo-1602143407151-7111542de6e8', 'photo-1602143407151-7111542de6e8', 700],
  ['photo-1531346878377-a5be20888e57', 'photo-1531346878377-a5be20888e57', 700],
  ['photo-1590874103328-eac38a683ce7', 'photo-1590874103328-eac38a683ce7', 700],
  ['photo-1576435728678-68d0fbf94e91', 'photo-1576435728678-68d0fbf94e91', 700],
  ['photo-1441974231531-c6227db76b6e', 'photo-1441974231531-c6227db76b6e', 800],
];
for (const [name, id, width] of sources) {
  const url = `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${width}&q=85`;
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!response.ok || !response.headers.get('content-type')?.startsWith('image/'))
    throw new Error(`Asset unavailable: ${id}`);
  writeFileSync(resolve(target, `${name}.jpg`), Buffer.from(await response.arrayBuffer()));
  console.log(`Saved ${name}`);
}
