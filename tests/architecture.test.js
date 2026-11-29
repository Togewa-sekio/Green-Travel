import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname, relative, resolve } from 'node:path';

const root = fileURLToPath(new URL('../server/', import.meta.url));
function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? files(join(dir, entry.name))
      : entry.name.endsWith('.js')
        ? [join(dir, entry.name)]
        : [],
  );
}
function imports(source) {
  return [
    ...source.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\s*\(\s*)['"]([^'"]+)['"]/g),
  ].map((m) => m[1]);
}
const sql =
  /\.(?:prepare|exec)\s*\(|(?:['"`]\s*)(?:SELECT\s|INSERT\s+INTO\s|UPDATE\s+\w+\s+SET\s|DELETE\s+FROM\s|ALTER\s+TABLE\s|CREATE\s+TABLE\s)/i;

test('architecture: HTTP adapters contain neither SQL nor repository/infrastructure imports', () => {
  for (const name of ['app.js', 'db.js', 'domain.js', 'growth.js', 'moderation.js', 'captcha.js']) {
    assert.doesNotMatch(
      readFileSync(join(root, name), 'utf8'),
      sql,
      `compatibility entry ${name} must not regain SQL`,
    );
  }
  for (const file of files(join(root, 'http'))) {
    const source = readFileSync(file, 'utf8');
    assert.doesNotMatch(source, sql, file);
    for (const dependency of imports(source))
      assert.doesNotMatch(
        dependency,
        /(?:repositories|infrastructure|composition|\/db\.js|node:sqlite|sqlite3|better-sqlite3)/,
        `${file}: ${dependency}`,
      );
  }
});

test('architecture: services use plain inputs and injected ports, never HTTP or concrete databases', () => {
  for (const file of files(join(root, 'services'))) {
    const source = readFileSync(file, 'utf8');
    assert.doesNotMatch(source, sql, file);
    assert.doesNotMatch(
      source,
      /\b(?:req|res)\s*\.|\.(?:status|cookie|send)\s*\(|\b(?:BEGIN|COMMIT|ROLLBACK)\b/,
      file,
    );
    for (const dependency of imports(source))
      assert.match(
        dependency,
        /^\.\.?\/(?:domain\/|[^/]+\.js$)/,
        `${file}: dependency must be domain or another service: ${dependency}`,
      );
  }
});

test('architecture: repositories do not own transactions or import business and HTTP layers', () => {
  for (const file of files(join(root, 'repositories'))) {
    const source = readFileSync(file, 'utf8');
    assert.doesNotMatch(
      source,
      /\b(?:BEGIN|COMMIT|ROLLBACK)\b|\b(?:fail|requireAdmin|estimate|addPoints)\s*\(/,
      file,
    );
    for (const dependency of imports(source))
      assert.match(dependency, /^\.\/[^/]+\.js$/, `${file}: ${dependency}`);
  }
});

test('architecture: pure domain stays independent; lower infrastructure does not construct services', () => {
  for (const file of files(join(root, 'domain'))) {
    const source = readFileSync(file, 'utf8');
    assert.doesNotMatch(source, sql, file);
    for (const dependency of imports(source))
      assert.match(dependency, /^\.\/[^/]+\.js$/, `${file}: ${dependency}`);
  }
  for (const file of files(join(root, 'infrastructure'))) {
    for (const dependency of imports(readFileSync(file, 'utf8')))
      assert.doesNotMatch(
        dependency,
        /(?:services|repositories|http|composition)/,
        `${file}: ${dependency}`,
      );
  }
});

test('architecture: all local backend imports resolve and layer edges contain no cycles', () => {
  const graph = new Map(
    files(root).map((file) => [
      resolve(file),
      imports(readFileSync(file, 'utf8'))
        .filter((p) => p.startsWith('.'))
        .map((p) => resolve(dirname(file), p)),
    ]),
  );
  for (const [file, deps] of graph)
    for (const dependency of deps)
      assert.ok(graph.has(dependency), `${relative(root, file)} -> ${dependency}`);
  const active = new Set(),
    done = new Set();
  function visit(file) {
    if (done.has(file)) return;
    assert.ok(!active.has(file), `circular import: ${file}`);
    active.add(file);
    for (const dependency of graph.get(file)) visit(dependency);
    active.delete(file);
    done.add(file);
  }
  for (const file of graph.keys()) visit(file);
});
