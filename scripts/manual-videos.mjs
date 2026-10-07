// Records the walkthrough videos for the user manual from a running DEMO sandbox.
//   FFMPEG=/path/to/ffmpeg node scripts/manual-videos.mjs [baseUrl] [outDir] [only]
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const puppeteer = createRequire(import.meta.url)('puppeteer');
const BASE = process.argv[2] || 'http://localhost:3002';
const OUT = process.argv[3] || 'public/user-manual/video';
const ONLY = process.argv[4] || '';
const FFMPEG = process.env.FFMPEG;
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const accounts = (await (await fetch(`${BASE}/api/auth/demo-accounts`)).json()).accounts;

const CURSOR = `
(() => {
  const el = document.createElement('div');
  el.id = '__cur'; el.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;width:22px;height:22px;left:0;top:0;transform:translate(-4px,-2px);transition:none';
  el.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M3 2l7 18 2.5-7.5L20 10z" fill="#111" stroke="#fff" stroke-width="1.5"/></svg>';
  const add = () => document.documentElement.appendChild(el);
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', add) : add();
  document.addEventListener('mousemove', (e) => { el.style.left = e.clientX + 'px'; el.style.top = e.clientY + 'px'; }, true);
  document.addEventListener('mousedown', (e) => {
    const r = document.createElement('div');
    r.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;border:3px solid #7a2a86;border-radius:50%;width:12px;height:12px;left:' + (e.clientX - 6) + 'px;top:' + (e.clientY - 6) + 'px;transition:all .5s ease-out;opacity:1';
    document.documentElement.appendChild(r);
    requestAnimationFrame(() => { r.style.width = '56px'; r.style.height = '56px'; r.style.left = (e.clientX - 28) + 'px'; r.style.top = (e.clientY - 28) + 'px'; r.style.opacity = '0'; });
    setTimeout(() => r.remove(), 600);
  }, true);
})();`;

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });

async function session(role, name, fn) {
  if (ONLY && ONLY !== name) return;
  const acc = accounts.find((a) => a.role === role);
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 760 });
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('theme', 'light'); localStorage.setItem('sidebar_pinned', 'true'); } catch {} });
  await page.evaluateOnNewDocument(CURSOR);
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('input');
  const h = helpers(page);
  const file = path.join(OUT, `${name}.mp4`);
  const rec = await page.screencast({ path: file, ffmpegPath: FFMPEG, speed: 1 });
  try {
    await sleep(800);
    if (name !== 'login') {
      await h.type('input', acc.email, 0); // first input
      const inp = await page.$$('input'); await inp[1].type(acc.password, { delay: 20 }); await page.keyboard.press('Enter');
      await sleep(4000);
    }
    await fn(page, h, acc);
    await sleep(1200);
  } catch (e) { console.log('video step failed', name, e.message); }
  await rec.stop();
  await page.close();
  console.log('recorded', file);
}

function helpers(page) {
  const pos = { x: 640, y: 380 };
  const move = async (x, y) => {
    const steps = 18;
    for (let i = 1; i <= steps; i++) { await page.mouse.move(pos.x + ((x - pos.x) * i) / steps, pos.y + ((y - pos.y) * i) / steps); await sleep(12); }
    pos.x = x; pos.y = y;
  };
  const center = async (handle) => { await handle.evaluate((e) => e.scrollIntoView({ block: 'center' })); await sleep(150); const b = await handle.boundingBox(); return b && { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const h = {
    sleep,
    async clickHandle(handle) { const c = await center(handle); if (!c) throw new Error('not visible'); await move(c.x, c.y); await sleep(250); await page.mouse.down(); await page.mouse.up(); await sleep(700); },
    async byText(text, sel = 'button, a, [role=button], label, span') {
      const hd = await page.evaluateHandle((t, s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent !== null).find((e) => e.textContent.trim().includes(t)), text, sel);
      const el = hd.asElement(); if (!el) throw new Error('no element with text ' + text); return el;
    },
    async click(text, sel) { await h.clickHandle(await h.byText(text, sel)); },
    async nav(label) { await h.clickHandle(await h.byText(label, 'aside a, aside button, nav a, nav button, a')); await sleep(1800); },
    async field(label, value) {
      const hd = await page.evaluateHandle((t) => { const l = [...document.querySelectorAll('label')].find((x) => x.textContent.trim().startsWith(t)); if (!l) return null; const box = l.parentElement; return box.querySelector('input, textarea'); }, label);
      const el = hd.asElement(); if (!el) throw new Error('no field ' + label);
      await h.clickHandle(el); await page.keyboard.type(value, { delay: 45 }); await sleep(300);
    },
    async type(sel, value) { const el = await page.$(sel); await h.clickHandle(el); await page.keyboard.type(value, { delay: 35 }); },
    async pickFrom(label, optionText) {
      const hd = await page.evaluateHandle((t) => { const l = [...document.querySelectorAll('label')].find((x) => x.textContent.trim().startsWith(t)); if (!l) return null; for (let n = l.parentElement; n && n.tagName !== 'FORM'; n = n.parentElement) { const b = [...n.querySelectorAll('button')].find((x) => !/New Department|Auto-Generate/.test(x.textContent) && x.offsetParent !== null); if (b) return b; } return null; }, label);
      const el = hd.asElement(); if (!el) throw new Error('no select ' + label);
      await h.clickHandle(el); await sleep(400);
      const hd2 = await page.evaluateHandle((t) => {
        const all = [...document.querySelectorAll('body *')].filter((e) => e.offsetParent !== null && e.children.length <= 3 && e.textContent.trim().startsWith(t));
        return all.filter((e) => !e.closest('label')).pop();
      }, optionText);
      const opt = hd2.asElement(); if (!opt) throw new Error('no option ' + optionText);
      await h.clickHandle(opt);
    },
    async scroll(y, el = 'main') { await page.evaluate((y, s) => { (document.querySelector(s) || document.scrollingElement).scrollBy({ top: y, behavior: 'smooth' }); }, y, el); await sleep(900); },
    async caption(text) {
      await page.evaluate((t) => { let c = document.getElementById('__cap'); if (!c) { c = document.createElement('div'); c.id = '__cap'; c.style.cssText = 'position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:2147483645;background:rgba(20,10,30,.88);color:#fff;font:600 17px Outfit,system-ui,sans-serif;padding:11px 20px;border-radius:12px;max-width:80%;text-align:center'; document.documentElement.appendChild(c); } c.textContent = t; c.style.display = t ? 'block' : 'none'; }, text);
      await sleep(900);
    },
  };
  return h;
}

// 1 ─ Sign in & tour
await session('super_admin', 'tour', async (page, h) => {
  await h.caption('Signed in: this is the Command Center');
  await sleep(2200);
  for (const [n, c] of [['Renewals', 'Renewals: every contract, one list'], ['Quotations', 'Quotations: build and send quotes'], ['Vendor Pricing', 'Vendor Pricing: costs and margins'], ['Users & Access', 'Users & Access: your team'], ['Departments', 'Departments & services'], ['Email Center', 'Email Center: automatic reminders'], ['Notifications', 'Notifications: today\'s tasks'], ['Analytics', 'Analytics: charts and trends']]) {
    await h.caption(c); await h.nav(n); await sleep(1800);
  }
  await h.caption('');
});

// 2 ─ Add a renewal
await session('super_admin', 'add-renewal', async (page, h) => {
  await h.caption('Open Renewals and click Add Renewal'); await h.nav('Renewals'); await sleep(1500);
  await h.click('Add Renewal'); await sleep(900);
  await h.caption('Choose the department and service');
  await h.pickFrom('Department', 'Cloud Services');
  await h.field('Invoice Number', 'INV-2026-501');
  await h.field('Client Name', 'Sunrise Traders');
  try { await h.pickFrom('Service Name', 'Google Workspace'); } catch (e) { console.log('service pick:', e.message); }
  await h.caption('Fill client, value and contact details');
  await h.field('Contract Value', '125000');
  await h.field('Client Email', 'accounts@sunrise.example');
  await h.field('Renewal owner', 'Priya');
  await h.field('Contact number', '9876543210');
  await h.caption('Pick the renewal date, then Save & Lock Record');
  await sleep(1200);
  await h.caption('');
});

// 3 ─ Quotation
await session('super_admin', 'quotation', async (page, h) => {
  await h.caption('Quotations → Create New Quote'); await h.nav('Quotations'); await sleep(1200);
  await h.click('Create New Quote'); await sleep(1500);
  await h.caption('Choose an existing client (or a new prospect)');
  try { await h.pickFrom('Select Client', 'Jetstream Software'); } catch (e) { console.log('client pick:', e.message); }
  await sleep(2500);
  await h.caption('Review line items, add add-ons, then preview and send');
  await h.scroll(500); await sleep(1500); await h.scroll(500); await sleep(1500);
  await h.caption('');
});

// 4 ─ Add team member
await session('super_admin', 'add-user', async (page, h) => {
  await h.caption('Users & Access → Add Team Member'); await h.nav('Users & Access'); await sleep(1200);
  await h.click('Add Team Member'); await sleep(900);
  await h.field('Full Name', 'Maya Patel');
  await h.field('Email Address', 'maya.patel@example.com');
  await h.caption('Pick the role and department; a temporary password is generated');
  try { await h.pickFrom('Department Assignment', 'Cloud Services'); } catch (e) { console.log('dept pick:', e.message); }
  await sleep(1500); await h.caption('');
});

// 5 ─ Reminder timeline
await session('super_admin', 'reminder-timeline', async (page, h) => {
  await h.caption('Email Center → Renewal Timeline'); await h.nav('Email Center'); await sleep(1200);
  await h.click('Renewal Timeline'); await sleep(1500);
  await h.caption('Set the time of day the reminders go out');
  await h.scroll(250); await sleep(1500);
  await h.caption('Each milestone: days before, who receives it, which template');
  await h.scroll(450); await sleep(2000); await h.caption('');
});

// 6 ─ Finance connection
await session('super_admin', 'finance-connect', async (page, h) => {
  await h.caption('Channel Integrations → Finance & Accounting'); await h.nav('Channel Integrations'); await sleep(1200);
  await h.click('Finance & Accounting'); await sleep(1200);
  await h.click('Add Application'); await sleep(1000);
  await h.caption('Pick your finance tool, then enter its API details');
  await h.click('Zoho Books', 'button'); await sleep(900);
  await h.field('Organization ID', '60012345678');
  await h.field('Client ID', '1000.ABCDEF');
  await sleep(1500); await h.caption('');
});

await browser.close();
