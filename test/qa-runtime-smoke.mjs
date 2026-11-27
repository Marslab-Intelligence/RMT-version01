import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import puppeteer from 'puppeteer';

const base = new URL(process.argv[2] || 'http://127.0.0.1:55846');
assert.ok(
  base.protocol === 'http:' && base.hostname === '127.0.0.1' && base.port
    && base.pathname === '/' && !base.username && !base.password,
  'Use the explicitly bound loopback origin of a disposable RMT instance.',
);

const output = process.env.QA_EVIDENCE_DIR;
const failures = [];
const samples = [];

async function check(name, fn) {
  try {
    await fn();
    console.log(`PASS ${name}`);
  } catch (error) {
    failures.push(name);
    console.error(`FAIL ${name} (${error.name}) ${error.message}`);
  }
}

for (const [path, expected] of [
  ['/api/live', [200]],
  ['/api/ready', [200]],
  ['/api/health', [200]],
  ['/api/version', [200]],
  ['/api/assistant/tasks', [401, 403]],
  ['/api/account/remi-profile', [401, 403]],
]) {
  await check(`HTTP ${path}`, async () => {
    const response = await fetch(new URL(path, base), { redirect: 'manual', signal: AbortSignal.timeout(5000) });
    await response.body?.cancel();
    assert.ok(expected.includes(response.status), `Expected ${expected.join(' or ')}, received ${response.status}`);
  });
}

let browser;
try {
  browser = await puppeteer.launch({ pipe: true, args: ['--disable-background-networking'] });
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    const url = request.url();
    const local = url.startsWith(`${base.origin}/`) || url.startsWith('data:');
    const decision = local ? request.continue() : request.abort();
    decision.catch(() => {});
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.name));

  for (const [name, viewport] of [
    ['desktop', { width: 1440, height: 900 }],
    ['mobile', { width: 390, height: 844 }],
  ]) {
    await check(`Chromium login form ${name}`, async () => {
      await page.setViewport(viewport);
      const start = performance.now();
      const response = await page.goto(new URL('/login', base).href, { waitUntil: 'domcontentloaded' });
      assert.equal(response?.status(), 200);
      await page.waitForSelector('form.is-signin input[placeholder="Email or username"]', { visible: true });
      assert.ok(await page.$('form.is-signin input[type=password]'));
      const loginFormReadyMs = Math.round(performance.now() - start);
      const widths = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        bodyWidth: document.documentElement.scrollWidth,
      }));
      samples.push({ name, ...widths, loginFormReadyMs });
      assert.equal(widths.bodyWidth, widths.viewport, 'Login page should fit horizontally');
      if (output) {
        const folder = join(output, 'screenshots');
        await mkdir(folder, { recursive: true });
        await page.screenshot({ path: join(folder, `login-${name}.png`) });
      }
    });
  }

  await check('Anonymous Remi route redirects to login', async () => {
    await page.goto(new URL('/ask', base).href, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => location.pathname === '/login');
  });
  await check('Browser has no uncaught page errors', () => assert.deepEqual(errors, []));
} catch (error) {
  failures.push('Chromium setup');
  console.error(`BLOCKED Chromium setup (${error.name})`);
} finally {
  await browser?.close();
}

if (output) {
  const folder = join(output, 'performance-results');
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'login-smoke.json'), JSON.stringify(samples, null, 2) + '\n');
}

if (failures.length) process.exitCode = 1;
