import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

export async function api(url, body) {
  const options = { credentials: 'same-origin', headers: {} };
  let storageKey;
  if (body !== undefined) {
    options.method = 'POST';
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
    storageKey = `request:${bytesToHex(sha256(new TextEncoder().encode(`${url}:${options.body}`)))}`;
    let key = sessionStorage.getItem(storageKey);
    if (!key) {
      key = bytesToHex(crypto.getRandomValues(new Uint8Array(24)));
      sessionStorage.setItem(storageKey, key);
    }
    options.headers['Idempotency-Key'] = key;
  }
  const controller = new AbortController();
  options.signal = controller.signal;
  const timeout = setTimeout(() => controller.abort(), 15000);
  let res;
  let data = null;
  let parsed = false;
  try {
    res = await fetch(url, options);
    try {
      data = await res.json();
      parsed = true;
    } catch (error) {
      // The timeout also covers reading the response body.
      if (controller.signal.aborted) throw error;
    }
  } catch {
    throw new Error(
      controller.signal.aborted
        ? '请求超时，结果尚未确认。请刷新查询记录后再重试'
        : '无法连接服务器，操作结果尚未确认。请查询记录并检查网络后重试',
    );
  } finally {
    clearTimeout(timeout);
  }
  if (storageKey && res.status < 500) sessionStorage.removeItem(storageKey);
  if (!res.ok) {
    if (res.status === 401 && !url.startsWith('/api/auth/'))
      window.dispatchEvent(new Event('auth-expired'));
    const error = new Error(data?.error || `请求失败（HTTP ${res.status}）`);
    error.status = res.status;
    throw error;
  }
  if (!parsed) {
    const error = new Error('服务器返回了无法解析的响应，请稍后重试');
    error.status = res.status;
    throw error;
  }
  return data;
}
