import { openSync, writeSync, closeSync } from 'node:fs';
import { Readable } from 'node:stream';
import { spec } from 'node:test/reporters';

// Keep the same readable output on screen and on disk without registering an
// extra native reporter (Node 24 warns about listeners when many are attached).
export default async function* report(source) {
  const file = openSync(new URL('../test-results/coverage.txt', import.meta.url), 'w');
  try {
    for await (const chunk of Readable.from(source).compose(spec())) {
      writeSync(file, chunk);
      yield chunk;
    }
  } finally {
    closeSync(file);
  }
}
