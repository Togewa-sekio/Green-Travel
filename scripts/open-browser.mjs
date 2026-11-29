import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';

export function windowsBrowserCandidates(env = process.env, exists = existsSync) {
  const locations = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean);
  return [
    ...new Set(
      locations.map((base) => join(base, 'Google', 'Chrome', 'Application', 'chrome.exe')),
    ),
  ].filter(exists);
}

function launchBrowser(file, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

export async function openBrowser(url) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'http:' || parsed.hostname !== '127.0.0.1')
    throw new Error('Only the local application address can be opened.');
  if (process.platform === 'win32') {
    for (const chrome of windowsBrowserCandidates()) {
      try {
        await launchBrowser(chrome, ['--new-tab', url]);
        return 'Google Chrome';
      } catch {
        // A stale installation can still fall back to the default browser.
      }
    }
    await promisify(execFile)('rundll32.exe', ['url.dll,FileProtocolHandler', url], {
      windowsHide: true,
      timeout: 10000,
    });
    return 'default browser';
  }
  await promisify(execFile)(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], {
    timeout: 10000,
  });
  return 'default browser';
}
