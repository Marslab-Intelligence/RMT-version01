// Captures the screenshots used by the user manual from a running DEMO sandbox (default http://localhost:3002).
//   node scripts/manual-capture.mjs [baseUrl] [outDir]
import { createRequire } from 'node:module';
import fs from 'node:fs';
const puppeteer = createRequire(import.meta.url)('puppeteer');
const BASE = process.argv[2] || 'http://localhost:3002';
const OUT = process.argv[3] || 'public/user-manual/img';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const accounts = (await (await fetch(`${BASE}/api/auth/demo-accounts`)).json()).accounts;
const W = 1600, H = 940;

const PAGES = {
  super_admin: [['dashboard', '/'], ['renewals', '/renewals'], ['quotations', '/quotations'], ['pricing', '/pricing'], ['billing', '/billing'], ['users', '/admin/users'], ['departments', '/admin/departments'], ['audit', '/activity-logs'], ['recovery', '/trash'], ['email-center', '/automation'], ['channels', '/channels'], ['notifications', '/notifications'], ['analytics', '/reports'], ['team-performance', '/analytics'], ['field-ops', '/visits'], ['settings', '/settings']],
  dept_admin: [['dashboard', '/'], ['renewals', '/renewals'], ['quotations', '/quotations'], ['team', '/admin/users'], ['services', '/admin/departments'], ['performance', '/analytics'], ['visits', '/visits'], ['insights', '/reports'], ['email-center', '/automation'], ['notifications', '/notifications']],
  user: [['dashboard', '/'], ['renewals', '/renewals'], ['quotations', '/quotations'], ['pricing', '/pricing'], ['visits', '/visits'], ['notifications', '/notifications']],
  ceo: [['dashboard', '/ceo/dashboard'], ['performance', '/ceo/performance'], ['departments', '/ceo/departments'], ['products', '/ceo/products'], ['vendors', '/ceo/vendors'], ['renewals', '/ceo/renewals'], ['forecast', '/ceo/forecast'], ['attention', '/ceo/attention'], ['reports', '/ceo/reports']],
  infra_manager: [['dashboard', '/'], ['renewals', '/renewals']],
};

// Extra states (a click, then a shot, then Escape). [file, route, button text (substring), selector-kind]
const ACTIONS = {
  super_admin: [
    ['renewals-add', '/renewals', 'Add Renewal'], ['renewals-columns', '/renewals', 'Columns'], ['renewals-import', '/renewals', 'Import'],
    ['quotations-new', '/quotations', 'Create New Quote'], ['pricing-add', '/pricing', 'Add Product Pricing'],
    ['users-add', '/admin/users', 'Add Team Member'], ['departments-create', '/admin/departments', 'Create Department'],
    ['email-templates', '/automation', 'Email Templates'], ['email-sender', '/automation', 'Outbound Sender'], ['email-timeline', '/automation', 'Renewal Timeline'],
    ['channels-finance', '/channels', 'Finance & Accounting'], ['channels-guides', '/channels', 'API Setup Guidelines'], ['channels-team', '/channels', 'Team Notifications'],
  ],
  dept_admin: [['renewals-add', '/renewals', 'Add Renewal'], ['team-add', '/admin/users', 'Add Team Member']],
  user: [['renewals-add', '/renewals', 'Add Renewal']],
};

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const spa = (page, path) => page.evaluate((p) => { history.pushState({}, '', p); window.dispatchEvent(new PopStateEvent('popstate')); }, path);
const clickText = (page, t) => page.evaluate((t) => { const b = [...document.querySelectorAll('button, a')].find((x) => x.textContent.trim().includes(t)); if (b) { b.click(); return true; } return false; }, t);

for (const role of Object.keys(PAGES)) {
  const acc = accounts.find((a) => a.role === role);
  if (!acc) { console.log('no account for', role); continue; }
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H });
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('theme', 'light'); localStorage.setItem('sidebar_pinned', 'true'); } catch {} });
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('input');
  if (role === 'super_admin') await page.screenshot({ path: `${OUT}/login.png` });
  const inp = await page.$$('input');
  await inp[0].type(acc.email); await inp[1].type(acc.password); await page.keyboard.press('Enter');
  await sleep(4500);
  for (const [name, path] of PAGES[role]) {
    await spa(page, path); await sleep(2800);
    await page.screenshot({ path: `${OUT}/${role}-${name}.png` });
    console.log('shot', role, name);
  }
  for (const [name, path, text] of ACTIONS[role] || []) {
    await spa(page, path); await sleep(2200);
    const ok = await clickText(page, text); await sleep(1500);
    if (ok) { await page.screenshot({ path: `${OUT}/${role}-${name}.png` }); console.log('shot', role, name); } else console.log('MISSING button', text);
    await page.keyboard.press('Escape'); await sleep(400);
  }
  await page.close();
}
await browser.close();
