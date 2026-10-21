import { chromium, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(join(tmpdir(), 'green-travel-browser-'));
const artifacts = resolve(root, 'test-results');
mkdirSync(artifacts, { recursive: true });
const port = await new Promise((resolve) => {
  const s = createServer();
  s.listen(0, '127.0.0.1', () => {
    const p = s.address().port;
    s.close(() => resolve(p));
  });
});
const server = spawn(process.execPath, ['server/index.js', '--production'], {
  cwd: root,
  env: {
    ...process.env,
    HOST: '127.0.0.1',
    PORT: String(port),
    DATA_FILE: join(dir, 'ui.sqlite'),
    SEED_DEMO: 'true',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let output = '';
server.stdout.on('data', (b) => (output += b));
server.stderr.on('data', (b) => (output += b));
const base = `http://127.0.0.1:${port}`;
let browser;
const errors = [];
const passed = [];
async function record(name, fn) {
  await fn();
  passed.push(name);
  console.log(`PASS ${name}`);
}
try {
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(base);
      if (r.ok) break;
    } catch {}
    if (server.exitCode !== null) throw new Error(output);
    await new Promise((r) => setTimeout(r, 100));
  }
  browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome',
    headless: true,
    args: ['--host-resolver-rules=MAP green-travel.test 127.0.0.1', '--no-proxy-server'],
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1100 },
    locale: 'zh-CN',
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base);
  await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible();
  await record('login and desktop dashboard', async () => {
    await page.getByRole('button', { name: '进入演示账户' }).click();
    await expect(page.getByRole('heading', { name: '林小满，今天也要绿意满满' })).toBeVisible();
    await expect
      .poll(() =>
        page.locator('.journey-banner img').evaluate((img) => img.complete && img.naturalWidth > 0),
      )
      .toBe(true);
    await page.screenshot({ path: join(artifacts, '01-dashboard.png'), fullPage: true });
  });
  await record('travel input, live estimate, real server save', async () => {
    await page.getByRole('button', { name: '记录出行', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('spinbutton').fill('5');
    await expect(dialog.locator('.estimate')).toContainText('0.825');
    await dialog.getByRole('button', { name: '确认提交' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('status')).toContainText('82 积分');
    await page.getByRole('button', { name: '绿色出行', exact: true }).click();
    await expect(page.getByRole('cell', { name: '5 km', exact: true }).first()).toBeVisible();
    await page.getByRole('button', { name: '记录出行', exact: true }).click();
    await page.getByRole('dialog').getByRole('spinbutton').fill('5');
    await page.getByRole('button', { name: '确认提交' }).click();
    await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('请勿重复');
    await page.getByRole('button', { name: '关闭', exact: true }).click();
  });
  await record(
    'monthly check-in loads only during request and preserves all month days',
    async () => {
      await page.getByRole('button', { name: '我的概览', exact: true }).click();
      const data = await (await context.request.get(`${base}/api/state`)).json();
      const today = data.today;
      const month = today.slice(0, 7);
      const expectedDays = new Date(
        Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0),
      ).getUTCDate();
      await expect(page.locator('.calendar-day')).toHaveCount(expectedDays);
      await expect(page.getByRole('button', { name: '下个月', exact: true })).toBeDisabled();
      await expect(
        page.getByRole('button', { name: '签到领积分', exact: true }).locator('.spin'),
      ).toHaveCount(0);
      let release;
      const held = new Promise((resolve) => {
        release = resolve;
      });
      await page.route(
        '**/api/checkin',
        async (route) => {
          await held;
          await route.continue();
        },
        { times: 1 },
      );
      await page.getByRole('button', { name: '签到领积分', exact: true }).click();
      await expect(page.locator('.checkin-panel button[aria-busy="true"] .spin')).toBeVisible();
      release();
      await expect(page.getByRole('button', { name: '已领取今日积分' })).toBeDisabled();
      await expect(
        page.getByRole('button', { name: '已领取今日积分' }).locator('.spin'),
      ).toHaveCount(0);
      await expect(page.locator('.calendar-day.today.hit')).toHaveCount(1);
      await expect(page.locator('.calendar-day.today.hit')).toContainText(
        String(Number(today.slice(-2))),
      );
      await expect(page.locator('.calendar-summary')).toContainText('1');
      await page.getByRole('button', { name: '上个月', exact: true }).click();
      await expect(page.getByRole('button', { name: '下个月', exact: true })).toBeEnabled();
      await page.getByRole('button', { name: '回到本月', exact: true }).click();
      await expect(page.locator('.month-calendar')).toHaveAttribute(
        'aria-label',
        `${month} 签到日历`,
      );
      await page.reload();
      await expect(page.getByRole('button', { name: '已领取今日积分' })).toBeDisabled();
      await expect(page.locator('.checkin-panel .spin')).toHaveCount(0);
      await page.screenshot({ path: join(artifacts, '06-monthly-checkin.png'), fullPage: true });
    },
  );
  await record('leaderboard range tabs', async () => {
    await page.getByRole('button', { name: '减排排行榜', exact: true }).click();
    await expect(page.locator('.rank-table tbody tr')).toHaveCount(5);
    await page.getByRole('button', { name: '总榜', exact: true }).click();
    await expect(page.getByRole('heading', { name: '累计减排榜' })).toBeVisible();
    await page.screenshot({ path: join(artifacts, '02-leaderboard.png'), fullPage: true });
  });
  await record('shop redemption confirmation and order cancellation', async () => {
    await page.getByRole('button', { name: '积分商城', exact: true }).click();
    await expect(page.locator('.product')).toHaveCount(4);
    for (const img of await page.locator('.product img').all()) {
      await expect
        .poll(() => img.evaluate((node) => node.complete && node.naturalWidth > 0))
        .toBe(true);
    }
    await page.screenshot({ path: join(artifacts, '03-shop.png'), fullPage: true });
    const product = page
      .locator('.product')
      .filter({ has: page.getByRole('heading', { name: '再生纸笔记本', exact: true }) });
    await product.getByRole('button', { name: '立即兑换' }).click();
    await page.getByRole('button', { name: '确认兑换', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: /我的兑换/ }).click();
    await expect(page.locator('.order-code')).toBeVisible();
    await page.getByRole('button', { name: '取消订单' }).click();
    await page.getByRole('button', { name: '确认取消' }).click();
    await expect(page.locator('.order-row .status')).toHaveText('已取消');
  });
  await record('community publish, like and delete', async () => {
    await page.getByRole('button', { name: '绿行社区', exact: true }).click();
    await page.getByRole('textbox', { name: '动态内容' }).fill('自动化测试：今天骑车去图书馆。');
    await page.getByRole('button', { name: '发布动态' }).click();
    await expect(page.locator('.post').first()).toContainText('今天骑车去图书馆');
    await page.locator('.post').first().locator('.like-button').click();
    await expect(page.locator('.post').first().locator('.like-button')).toHaveText('1');
    await page.screenshot({ path: join(artifacts, '04-community.png'), fullPage: true });
    await page.locator('.post').first().getByRole('button', { name: '删除动态' }).click();
    await page.getByRole('button', { name: '确认删除' }).click();
    await expect(page.locator('.post')).toHaveCount(2);
  });
  await record('wallet, export download and profile update', async () => {
    await page.getByRole('button', { name: '我的积分', exact: true }).click();
    await expect(page.getByRole('heading', { name: '积分流水' })).toBeVisible();
    await page.getByRole('button', { name: '绿色出行', exact: true }).click();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('link', { name: '导出记录' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('green-travel.csv');
    await page.getByRole('button', { name: '账户设置', exact: true }).first().click();
    await page.getByLabel('昵称', { exact: true }).fill('测试小满');
    await page.getByRole('button', { name: '保存资料' }).click();
    await expect(page.locator('.sidebar-user')).toContainText('测试小满');
  });
  await record('tablet and mobile layouts contain no page overflow', async () => {
    await page.goto(`${base}/#dashboard`);
    for (const width of [1024, 768, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.waitForTimeout(300);
      const metrics = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        width: innerWidth,
      }));
      expect(metrics.scroll).toBeLessThanOrEqual(metrics.width + 1);
      await page.screenshot({ path: join(artifacts, `dashboard-${width}.png`), fullPage: true });
    }
    await page.setViewportSize({ width: 1440, height: 1100 });
  });
  await record('admin inventory editor and order verification', async () => {
    await page.getByRole('button', { name: '积分商城', exact: true }).click();
    await page
      .locator('.product')
      .filter({ has: page.getByRole('heading', { name: '再生纸笔记本', exact: true }) })
      .getByRole('button', { name: '立即兑换' })
      .click();
    await page.getByRole('button', { name: '确认兑换', exact: true }).click();
    await page.getByRole('button', { name: /我的兑换/ }).click();
    const code = (await page.locator('.order-code').textContent()).replace('核销码', '').trim();
    await page.getByRole('button', { name: '退出登录' }).click();
    await page.getByLabel('账号', { exact: true }).fill('admin');
    await page.getByLabel('密码', { exact: true }).fill('Green2026!');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await page.getByRole('button', { name: '运营工作台', exact: true }).click();
    await page.getByRole('textbox', { name: '订单核销码' }).fill(code);
    await page.getByRole('button', { name: '确认核销' }).click();
    await expect(page.getByRole('status')).toContainText('已核销');
    await page.getByRole('button', { name: '添加商品' }).click();
    const d = page.getByRole('dialog');
    await d.getByLabel('商品名称').fill('测试环保杯');
    await d.getByLabel('商品描述').fill('自动化测试创建');
    await d.getByRole('button', { name: '保存商品' }).click();
    await expect(page.getByRole('cell', { name: '测试环保杯', exact: true })).toBeVisible();
    await page.screenshot({ path: join(artifacts, '05-admin.png'), fullPage: true });
  });
  await record('password change logs out and the new password works', async () => {
    await page.getByRole('button', { name: '账户设置', exact: true }).first().click();
    await page.getByLabel('当前密码', { exact: true }).fill('Green2026!');
    await page.getByLabel('新密码', { exact: true }).fill('Changed2026!');
    await page.getByLabel('确认新密码', { exact: true }).fill('Changed2026!');
    await page.getByRole('button', { name: '更新密码并重新登录' }).click();
    await expect(page.getByRole('heading', { name: '欢迎回来' })).toBeVisible();
    await page.getByLabel('账号', { exact: true }).fill('admin');
    await page.getByLabel('密码', { exact: true }).fill('Changed2026!');
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await expect(page.getByRole('button', { name: '运营工作台', exact: true })).toBeVisible();
  });
  await record('new-account registration starts with empty real data', async () => {
    await page.getByRole('button', { name: '退出登录' }).click();
    await page.getByRole('button', { name: '还没有账号？注册账户' }).click();
    await page.getByLabel('昵称', { exact: true }).fill('全新用户');
    await page.getByLabel('账号', { exact: true }).fill('new_browser_user');
    await page.getByLabel('密码', { exact: true }).fill('Browser2026!');
    await page.getByRole('button', { name: '创建账户' }).click();
    await expect(page.getByRole('heading', { name: '全新用户，今天也要绿意满满' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '还没有出行记录' })).toBeVisible();
  });
  await record('network failure after save retries exactly once', async () => {
    await page.getByRole('button', { name: '记录出行', exact: true }).click();
    await page.getByRole('dialog').getByRole('spinbutton').fill('12.34');
    await page.route(
      '**/api/trips',
      async (route) => {
        await route.fetch();
        await route.abort('failed');
      },
      { times: 1 },
    );
    await page.getByRole('button', { name: '确认提交' }).click();
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('无法连接');
    await page.getByRole('button', { name: '确认提交' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    let data = await (await context.request.get(`${base}/api/state`)).json();
    expect(data.trips).toHaveLength(1);
    expect(data.user.points).toBe(203);

    await page.getByRole('button', { name: '记录出行', exact: true }).click();
    await page.getByRole('dialog').getByRole('spinbutton').fill('12.35');
    await page.route(
      '**/api/trips',
      async (route) => {
        await route.fetch();
        await route.fulfill({
          status: 502,
          contentType: 'application/json',
          body: JSON.stringify({ error: '模拟网关故障' }),
        });
      },
      { times: 1 },
    );
    await page.getByRole('button', { name: '确认提交' }).click();
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('模拟网关故障');
    await page.getByRole('button', { name: '确认提交' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    data = await (await context.request.get(`${base}/api/state`)).json();
    expect(data.trips).toHaveLength(2);
    expect(data.user.points).toBe(406);
  });
  await record(
    'a failed page refresh after a saved action does not report a failed save',
    async () => {
      await page.getByRole('button', { name: '记录出行', exact: true }).click();
      await page.getByRole('dialog').getByRole('spinbutton').fill('1');
      await page.route('**/api/state', (route) => route.abort('failed'), { times: 1 });
      await page.getByRole('button', { name: '确认提交' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.getByRole('status')).toContainText('操作已保存');
      await page.getByRole('button', { name: '刷新数据' }).click();
      await expect(page.getByRole('status')).toContainText('数据已刷新');
      const data = await (await context.request.get(`${base}/api/state`)).json();
      expect(data.trips).toHaveLength(3);
      expect(data.user.points).toBe(422);
    },
  );
  await record('offline assets, all views and narrow-screen navigation', async () => {
    await context.route('**/*', (route) =>
      new URL(route.request().url()).origin === base ? route.continue() : route.abort(),
    );
    const names = [
      '我的概览',
      '绿色出行',
      '减排排行榜',
      '积分商城',
      '绿行社区',
      '我的积分',
      '账户设置',
      '使用指南',
    ];
    for (const width of [1440, 1024, 390]) {
      await page.setViewportSize({ width, height: 1100 });
      for (const name of names) {
        if (width < 700) await page.getByRole('button', { name: '展开导航' }).click();
        await page.locator('.sidebar').getByRole('button', { name, exact: true }).click();
        await expect(page.locator('main h1')).toBeVisible();
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        ).toBe(true);
        for (const img of await page.locator('main img').all()) {
          if (!(await img.isVisible())) continue;
          await img.scrollIntoViewIfNeeded();
          await expect
            .poll(() => img.evaluate((node) => node.complete && node.naturalWidth > 0))
            .toBe(true);
        }
      }
    }
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.goto(`${base}/#dashboard`);
    await expect(page.locator('.recharts-area-curve')).toBeVisible();
  });
  await record(
    'HTTP LAN-like origins support login, check-in and travel without secure-context crypto',
    async () => {
      const networkContext = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
      try {
        const networkPage = await networkContext.newPage();
        networkPage.on('pageerror', (e) => errors.push(e.message));
        await networkPage.goto(`http://green-travel.test:${port}`);
        expect(await networkPage.evaluate(() => window.isSecureContext)).toBe(false);
        expect(await networkPage.evaluate(() => typeof crypto.subtle)).toBe('undefined');
        await networkPage.getByRole('button', { name: '进入演示账户' }).click();
        await expect(networkPage.getByRole('heading', { name: /今天也要绿意满满/ })).toBeVisible();
        await expect(
          networkPage.getByRole('button', { name: '已领取今日积分' }).locator('.spin'),
        ).toHaveCount(0);
        await networkPage.getByRole('button', { name: '记录出行', exact: true }).click();
        await networkPage.getByRole('dialog').getByRole('spinbutton').fill('6.78');
        await networkPage.getByRole('button', { name: '确认提交' }).click();
        await expect(networkPage.getByRole('dialog')).toHaveCount(0);
        await expect(networkPage.getByRole('status')).toContainText('111 积分');
        await networkPage.getByRole('button', { name: '退出登录' }).click();
        await networkPage.getByLabel('账号', { exact: true }).fill('new_browser_user');
        await networkPage.getByLabel('密码', { exact: true }).fill('Browser2026!');
        await networkPage.getByRole('button', { name: '登录', exact: true }).click();
        await networkPage.getByRole('button', { name: '签到领积分', exact: true }).click();
        await expect(networkPage.getByRole('button', { name: '已领取今日积分' })).toBeDisabled();
        await expect(networkPage.locator('.checkin-panel .spin')).toHaveCount(0);
      } finally {
        await networkContext.close();
      }
    },
  );
  expect(errors).toEqual([]);
  console.log(`Browser tests passed: ${passed.length}; page errors: ${errors.length}`);
  writeFileSync(
    join(artifacts, 'browser-report.json'),
    JSON.stringify({ passed, errors }, null, 2),
  );
} catch (e) {
  console.error(e);
  console.error(output);
  if (browser) {
    for (const context of browser.contexts())
      for (const page of context.pages())
        await page
          .screenshot({ path: join(artifacts, 'failure.png'), fullPage: true })
          .catch(() => {});
  }
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.kill();
  await new Promise((r) => (server.exitCode !== null ? r() : server.once('exit', r)));
  rmSync(dir, { recursive: true, force: true });
}
