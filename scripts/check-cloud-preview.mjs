import { chromium, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('http://127.0.0.1:4186');
  await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible();
  await expect
    .poll(() =>
      page.locator('.login-visual img').evaluate((img) => img.complete && img.naturalWidth > 0),
    )
    .toBe(true);
  mkdirSync('test-results', { recursive: true });
  await page.screenshot({ path: 'test-results/cloud-private-preview.png', fullPage: true });
  expect(errors).toEqual([]);
  console.log('Cloud preview: login page and local image rendered correctly; no page errors.');
} finally {
  await browser.close();
}
