import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import puppeteer from 'puppeteer';
import { readCsv } from '../src/lib/exportCore.js';
import ExcelJS from 'exceljs';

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

  if (process.env.QA_DEMO_KEYBOARD === '1') {
    await check('Keyboard focus stays in visible authentication controls', async () => {
      await page.setViewport({ width: 1440, height: 900 });
      for (const [route, hidden] of [
        ['/login', '.as-form.is-signup, .as-panel.is-right'],
        ['/signup', '.as-form.is-signin, .as-panel.is-left'],
      ]) {
        await page.goto(new URL(route, base).href, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('.as-card');
        for (let step = 0; step < 24; step += 1) {
          await page.keyboard.press('Tab');
          assert.equal(await page.evaluate(selector => Boolean(document.activeElement.closest(selector)), hidden), false,
            `The inactive controls on ${route} should stay out of the Tab sequence`);
        }
        if (output && route === '/login') {
          await page.screenshot({ path: join(output, 'screenshots', 'qa-016-login-focus-after.png') });
        }
      }
    });

    await check('Demo accounts support keyboard selection', async () => {
      await page.setViewport({ width: 1440, height: 900 });
      await page.goto(new URL('/login/demo', base).href, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.as-demo-item', { visible: true });
      const count = await page.$$eval('button.as-demo-item', (buttons) => buttons.length);
      assert.ok(count > 0, 'The disposable runtime must have a demo account picker');
      const visited = new Set();
      for (let index = 0; index < 40 && visited.size < count; index += 1) {
        await page.keyboard.press('Tab');
        const selected = await page.evaluate(() => {
          const active = document.activeElement;
          return active.matches('button.as-demo-item:focus-visible')
            ? active.querySelector('.as-demo-email').textContent
            : null;
        });
        if (selected) visited.add(selected);
      }
      assert.equal(visited.size, count, 'Each demo account must be reachable by keyboard');
      if (output) await page.screenshot({ path: join(output, 'screenshots', 'qa-006-demo-after.png') });
      await page.keyboard.press('Enter');
      const selected = await page.evaluate(() => {
        const email = document.querySelector('.is-signin input[autocomplete="username"]');
        const password = document.querySelector('.is-signin input[autocomplete="current-password"]');
        return email.value === document.activeElement.querySelector('.as-demo-email')?.textContent
          && password.value.length > 0;
      });
      assert.ok(selected, 'Enter should populate the selected demo account');
    });
  }

  await check('Anonymous Remi route redirects to login', async () => {
    await page.goto(new URL('/ask', base).href, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => location.pathname === '/login');
  });

  if (process.env.QA_SIGNUP_WORKFLOW === '1') {
    await check('Signup success describes the active account and sign-in action', async () => {
      await page.setViewport({ width: 1440, height: 900 });
      await page.goto(new URL('/signup', base).href, { waitUntil: 'domcontentloaded' });
      const form = '.as-form.is-signup';
      await page.locator(`${form} input[autocomplete=organization]`).fill('QA Signup Fixture');
      await page.locator(`${form} input[autocomplete=email]`).fill(`qa-${randomUUID()}@example.test`);
      await page.locator(`${form} input[autocomplete=new-password]`).fill(`Qa1!${randomUUID()}`);
      await page.locator(`${form} input[type=checkbox]`).click();
      const response = page.waitForResponse(reply => reply.url() === new URL('/api/auth/signup', base).href && reply.request().method() === 'POST');
      await page.locator(`${form} button[type=submit]`).click();
      assert.equal((await response).status(), 201);
      await page.waitForSelector(`${form} p::-p-text(Sign in to continue)`, { visible: true });
      await page.waitForSelector(`${form} button::-p-text(Sign In Now)`, { visible: true });
      if (output) await page.screenshot({ path: join(output, 'screenshots', 'qa-015-signup-after.png') });
    });
  }

  if (process.env.QA_DEMO_WORKFLOWS === '1') {
    await check('Fixture Super Admin signs in through the demo form', async () => {
      await page.setViewport({ width: 1440, height: 900 });
      await page.goto(new URL('/login/demo', base).href, { waitUntil: 'domcontentloaded' });
      await page.locator('button.as-demo-item::-p-text(Demo Admin)').click();
      await page.locator('.is-signin button[type=submit]').click();
      await page.locator('button::-p-text(Continue without sharing)').click();
      await page.waitForFunction(() => location.pathname === '/');
    });

    if (process.env.QA_REMI_EXPORT === '1') {
      await check('Remi attaches a workbook from the typed follow-up and reuses the same snapshot for PDF', async () => {
        await page.goto(new URL('/ask', base).href, { waitUntil: 'domcontentloaded' });
        const downloads = await mkdtemp(join(tmpdir(), 'rmt-remi-downloads-'));
        const session = await page.createCDPSession();
        const submit = async (prompt) => {
          await page.locator('.remi-dock textarea').fill(prompt);
          await page.locator('button[aria-label="Send message"]').click();
        };
        const download = async (format) => {
          // Use the filename text after the associated artifact card has appeared.
          await page.waitForFunction(ext => [...document.querySelectorAll('.remi-file strong')].some(node => node.textContent.endsWith(ext)), {}, `.${format}`);
          const name = await page.evaluate(ext => [...document.querySelectorAll('.remi-file strong')].findLast(node => node.textContent.endsWith(ext)).textContent, `.${format}`);
          const button = await page.evaluateHandle(filename => [...document.querySelectorAll('.remi-file')].findLast(node => node.querySelector('strong').textContent === filename).querySelector('button:last-child'), name);
          await button.asElement().click();
          for (let attempt = 0; attempt < 50; attempt += 1) {
            const local = await readFile(join(downloads, name)).catch(error => {
              if (error.code === 'ENOENT') return null;
              throw error;
            });
            if (local?.length) {
              await rm(join(downloads, name));
              return local;
            }
            await new Promise(resolve => setTimeout(resolve, 100));
          }
          assert.fail(`Browser did not download ${name}`);
        };
        try {
          await session.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
          const live = page.waitForResponse(reply => reply.url() === new URL('/api/assistant/ask', base).href && reply.request().method() === 'POST');
          await submit('Show my daily renewal snapshot');
          const { visual } = await (await live).json();
          assert.equal(visual.kind, 'daily_dashboard');
          await page.waitForSelector('.remi-dash');
          let assistantRequests = 0;
          const trackAssistantRequest = request => {
            if (request.url() === new URL('/api/assistant/ask', base).href && request.method() === 'POST') assistantRequests += 1;
          };
          page.on('request', trackAssistantRequest);
          await submit('give in in excel format');
          const workbook = new ExcelJS.Workbook();
          await workbook.xlsx.load(await download('xlsx'));
          assert.equal(assistantRequests, 0, 'A saved reply should export without asking the model');
          page.off('request', trackAssistantRequest);
          assert.equal(workbook.getWorksheet('Snapshot').getCell('C3').value, visual.metrics.open.amount.value);
          if (output) {
            await page.$eval('.remi-file', card => card.scrollIntoView({ block: 'center', behavior: 'instant' }));
            await page.screenshot({ path: join(output, 'screenshots', 'remi-typed-excel.png') });
          }
          await page.setViewport({ width: 390, height: 844 });
          await page.reload({ waitUntil: 'domcontentloaded' });
          await submit('Give me the same report in PDF with charts');
          const pdf = await download('pdf');
          assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
          assert.ok(pdf.includes(Buffer.from('Open renewal value by risk')));
          assert.ok(pdf.includes(Buffer.from(new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(visual.metrics.open.amount.value))));
          if (output) await page.screenshot({ path: join(output, 'screenshots', 'remi-export-mobile.png') });
          await submit('convert this in excel');
          await page.waitForFunction(() => [...document.querySelectorAll('.remi-file strong')].filter(node => node.textContent.endsWith('.xlsx')).length === 2);
          const reexport = new ExcelJS.Workbook();
          await reexport.xlsx.load(await download('xlsx'));
          assert.deepEqual(reexport.getWorksheet('Snapshot').getSheetValues(), workbook.getWorksheet('Snapshot').getSheetValues());
        } finally {
          await session.detach();
          await rm(downloads, { recursive: true, force: true });
        }
      });
    }

    await check('Activity Logs can select a workspace user', async () => {
      await page.goto(new URL('/activity-logs', base).href, { waitUntil: 'domcontentloaded' });
      await page.locator('button::-p-text(All Operating Users)').click();
      const option = '.dropdown-menu-glass button::-p-text(Demo Dept Admin)';
      await page.waitForSelector(option, { visible: true });
      if (output) await page.screenshot({ path: join(output, 'screenshots', 'qa-009-activity-after.png') });
      await page.locator(option).click();
      await page.waitForSelector('main button::-p-text(Demo Dept Admin)');
    });

    await check('Reports portfolio labels fit at 360 px and 390 px', async () => {
      for (const width of [360, 390]) {
        await page.setViewport({ width, height: 844 });
        await page.goto(new URL('/reports', base).href, { waitUntil: 'domcontentloaded' });
        const label = await page.waitForSelector('main p::-p-text(Active Portfolio)', { visible: true });
        const secondLabel = await page.waitForSelector('main p::-p-text(Pending Reminders)', { visible: true });
        const measurements = await Promise.all([label, secondLabel].map(element => element.evaluate(node => ({
          labelFits: node.scrollWidth <= node.clientWidth,
          valueFits: node.parentElement.nextElementSibling.scrollWidth <= node.parentElement.nextElementSibling.clientWidth,
          top: node.getBoundingClientRect().top,
        }))));
        assert.ok(measurements.every(item => item.labelFits && item.valueFits), `Report labels and values must fit at ${width} px`);
        assert.ok(measurements[1].top > measurements[0].top, 'The portfolio cards should stack on mobile');
        if (output && width === 360) {
          await page.screenshot({ path: join(output, 'screenshots', 'qa-010-reports-after.png') });
        }
      }
    });

    const reportClient = process.env.QA_REPORT_CSV_CLIENT;
    if (reportClient) {
      await check('Reports exports a filtered client name containing a hash intact', async () => {
        assert.ok(reportClient.includes('#'), 'Use a synthetic client name containing a hash');
        await page.setViewport({ width: 1440, height: 900 });
        await page.goto(new URL('/reports', base).href, { waitUntil: 'domcontentloaded' });
        await page.locator('main p::-p-text(Total Contract Pipeline)').click();
        await page.locator('input[placeholder="Search client, vendor, service..."]').fill(reportClient);
        await page.waitForFunction((client) => document.body.innerText.includes(client), {}, reportClient);
        const downloads = await mkdtemp(join(tmpdir(), 'rmt-report-'));
        const session = await page.createCDPSession();
        try {
          await session.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
          await page.locator('button::-p-text(Export CSV)').click();
          let content = '';
          for (let attempt = 0; attempt < 30 && !content; attempt += 1) {
            await new Promise(resolve => setTimeout(resolve, 100));
            content = await readFile(join(downloads, 'report-pipeline_kpi.csv'), 'utf8').catch(error => {
              if (error.code === 'ENOENT') return '';
              throw error;
            });
          }
          const [header, ...records] = readCsv(content, ',');
          assert.ok(header, 'The downloaded CSV should contain a header');
          const clientColumn = header.indexOf('client_name');
          assert.notEqual(clientColumn, -1);
          const record = records.find(row => row[clientColumn] === reportClient);
          assert.ok(record, 'The downloaded CSV should contain the complete client name');
          assert.equal(record.length, header.length, 'The downloaded record should contain all columns');
        } finally {
          await session.detach();
          await rm(downloads, { recursive: true, force: true });
        }
      });
    }
  }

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
