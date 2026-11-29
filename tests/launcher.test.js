import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { windowsBrowserCandidates, openBrowser } from '../scripts/open-browser.mjs';

test('browser discovery checks Chrome installations and deduplicates paths', () => {
  const env = {
    ProgramFiles: 'C:/Programs',
    'ProgramFiles(x86)': 'C:/Programs',
    LOCALAPPDATA: 'C:/User',
  };
  const found = windowsBrowserCandidates(env, () => true);
  assert.deepEqual(found, [
    join('C:/Programs', 'Google', 'Chrome', 'Application', 'chrome.exe'),
    join('C:/User', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ]);
  assert.deepEqual(
    windowsBrowserCandidates(env, () => false),
    [],
  );
  assert.deepEqual(
    windowsBrowserCandidates({}, () => true),
    [],
  );
});

test('browser opener rejects nonlocal and non-HTTP addresses', async () => {
  for (const url of ['https://example.com', 'file:///C:/Windows', 'http://evil.example']) {
    await assert.rejects(openBrowser(url), /Only the local application/);
  }
});

test('reuse path waits for browser launch and interactive startup retains its output', () => {
  const launcher = readFileSync(new URL('../scripts/launch.mjs', import.meta.url), 'utf8');
  assert.match(launcher, /await openBrowser\(url\);\s*process\.exit\(0\)/);
  const cmd = readFileSync(new URL('../start.cmd', import.meta.url), 'utf8');
  assert.match(cmd, /if \/I "%~1"=="--no-open" exit \/b/);
  assert.match(cmd, /pause >nul/);
});
