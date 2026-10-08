// Records the walkthrough videos for the user manual from a running DEMO sandbox.
//   FFMPEG=/path/to/ffmpeg MSEDGE_TTS=<path to msedge-tts> node scripts/manual-videos.mjs [baseUrl] [outDir] [onlyVideoName]
// Needs internet for the neural voice (Microsoft Edge TTS); narration is cached in .tts-cache/
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
const puppeteer = createRequire(import.meta.url)('puppeteer');
const BASE = process.argv[2] || 'http://localhost:3002';
const OUT = process.argv[3] || 'public/user-manual/video';
const ONLY = process.argv[4] || '';
const FFMPEG = process.env.FFMPEG;
const VOICE = process.env.VOICE || 'en-IN-NeerjaNeural';
const TTS_DIR = process.env.TTS_DIR || '.tts-cache';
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


// ── Narration: Microsoft Edge neural voice (msedge-tts), cached per line ──────────────────────────
const { MsEdgeTTS, OUTPUT_FORMAT } = await import(process.env.MSEDGE_TTS || 'msedge-tts');
fs.mkdirSync(TTS_DIR, { recursive: true });
async function narrate(text) {
  const key = crypto.createHash('sha1').update(VOICE + '|' + text).digest('hex').slice(0, 16);
  const dir = path.join(TTS_DIR, key); const file = path.join(dir, 'audio.mp3');
  if (!fs.existsSync(file)) {
    fs.mkdirSync(dir, { recursive: true });
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const tts = new MsEdgeTTS();
        await tts.setMetadata(VOICE, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
        await tts.toFile(dir, text); break;
      } catch (e) { if (attempt === 3) throw e; await sleep(1500); }
    }
  }
  const r = spawnSync(FFMPEG, ['-hide_banner', '-i', file], { encoding: 'utf8' });
  const m = /Duration: (\d+):(\d+):(\d+\.\d+)/.exec(r.stderr);
  const dur = m ? +m[1] * 3600 + +m[2] * 60 + parseFloat(m[3]) : 4;
  return { file, dur };
}

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });

// Records one video. `script(h)` uses h.step(narration, action) so every spoken line starts exactly when its action starts
// and the next line waits until the voice has finished: audio and picture cannot drift apart.
async function session(role, name, script) {
  if (ONLY && ONLY !== name) return;
  const acc = accounts.find((a) => a.role === role);
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 760 });
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('theme', 'light'); localStorage.setItem('sidebar_pinned', 'true'); } catch {} });
  await page.evaluateOnNewDocument(CURSOR);
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('input');
  const h = helpers(page);

  // Pre-render all narration first so recording never waits on the network
  const lines = script.lines;
  const clips = new Map();
  for (const l of lines) clips.set(l, await narrate(l));

  const raw = path.join(OUT, `${name}.raw.mp4`);
  const rec = await page.screencast({ path: raw, ffmpegPath: FFMPEG, speed: 1 });
  const t0 = Date.now();
  const cues = [];
  await sleep(600);
  h.step = async (line, action) => {
    const clip = clips.get(line); if (!clip) throw new Error('unscripted line: ' + line);
    cues.push({ at: (Date.now() - t0) / 1000, file: clip.file });
    // 8px marker in the top-left corner, visible for ~0.5 s: the picture itself tells us when each line must start
    await page.evaluate(() => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;left:0;top:0;width:8px;height:8px;z-index:2147483647;background:#ff00ff'; document.documentElement.appendChild(d); setTimeout(() => d.remove(), 550); });
    await h.caption(line, 0);
    const hold = sleep(clip.dur * 1000 + 450);
    try { if (action) await action(); } catch (e) { console.log('  step action failed:', line.slice(0, 40), '-', e.message); }
    await hold;
  };
  h.login = async () => {
    const inp = await page.$$('input');
    await h.clickHandle(inp[0]); await page.keyboard.type(acc.email, { delay: 20 });
    await h.clickHandle(inp[1]); await page.keyboard.type(acc.password, { delay: 20 }); await page.keyboard.press('Enter');
    await sleep(3800);
  };
  try { await script.run(page, h); await h.caption('', 0); await sleep(700); } catch (e) { console.log('video failed', name, e.message); }
  await sleep(400);
  const total = (Date.now() - t0) / 1000;
  await rec.stop();
  await page.close();

  // Read the markers back out of the recorded video: each rising edge is the exact picture time at which a step began.
  const sig = spawnSync(FFMPEG, ['-hide_banner', '-i', raw, '-vf', 'crop=8:8:0:0,fps=50,signalstats,metadata=print:file=-:key=lavfi.signalstats.VAVG', '-an', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const frames = [...sig.stdout.matchAll(/pts_time:([\d.]+)\s+lavfi\.signalstats\.VAVG=([\d.]+)/g)].map((m) => [+m[1], +m[2]]);
  const onsets = []; let prev = 0;
  for (const [t, v] of frames) { if (v > 170 && prev <= 170) onsets.push(t); prev = v; }
  let times = onsets;
  if (onsets.length !== cues.length) { console.log(`  WARNING: found ${onsets.length} markers for ${cues.length} steps; falling back to wall-clock`); times = cues.map((c) => c.at); }
  const lag = onsets.length === cues.length ? onsets.map((t, i) => t - cues[i].at) : [];
  const out = path.join(OUT, `${name}.mp4`);
  const args = ['-v', 'error', '-y', '-i', raw];
  cues.forEach((c) => args.push('-i', c.file));
  const filt = cues.map((c, i) => `[${i + 1}:a]adelay=${Math.max(0, Math.round(times[i] * 1000))}:all=1[a${i}]`).join(';') + `;${cues.map((_, i) => `[a${i}]`).join('')}amix=inputs=${cues.length}:normalize=0:duration=longest[aout]`;
  // top 8 rows (the marker) are cropped away
  args.push('-filter_complex', filt, '-map', '0:v', '-vf', 'crop=1280:752:0:8', '-map', '[aout]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '30', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', out);
  const r = spawnSync(FFMPEG, args, { encoding: 'utf8' });
  if (r.status !== 0) console.log('mux failed', r.stderr);
  else { fs.unlinkSync(raw); console.log(`recorded ${out} (${total.toFixed(1)}s wall, ${cues.length} narrated steps, picture-vs-wall lag ${lag.map((x) => x.toFixed(1)).join('/')}s)`); }
  fs.writeFileSync(path.join(TTS_DIR, `${name}.cues.json`), JSON.stringify({ wall: cues.map((c) => c.at), picture: times }, null, 1));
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
    async caption(text, wait = 900) {
      await page.evaluate((t) => { let c = document.getElementById('__cap'); if (!c) { c = document.createElement('div'); c.id = '__cap'; c.style.cssText = 'position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:2147483645;background:rgba(20,10,30,.88);color:#fff;font:600 16px Outfit,system-ui,sans-serif;padding:11px 20px;border-radius:12px;max-width:80%;text-align:center'; document.documentElement.appendChild(c); } c.textContent = t; c.style.display = t ? 'block' : 'none'; }, text);
      if (wait) await sleep(wait);
    },
  };
  return h;
}


const nav = (h, label) => () => h.nav(label);
const L = (...a) => a;

// 1 ─ Tour
{
  const lines = {
    a: 'Welcome to R M T, the Renewal Management Tool. In this short tour you will sign in and visit the main pages.',
    b: 'This is the Command Center. It shows your users, total contract value, overdue renewals, and the profit of each department.',
    c: 'Renewals lists every contract that needs renewing, with its client, service, value, date and status.',
    d: 'Quotations is where you build a quote, preview it, and email it to your client.',
    e: 'Vendor Pricing shows what you pay your vendors, what you charge, and your margin.',
    f: 'Users and Access is where you add team members and decide what each person can do.',
    g: 'Departments groups your services and your people.',
    h: 'The Email Center controls the automatic reminders sent to your clients.',
    i: 'Notifications is your daily to-do list: renewals due today, overdue, and client replies.',
    j: 'Analytics turns your data into charts. That is the tour. The other videos show each task step by step.',
  };
  await session('super_admin', 'tour', { lines: Object.values(lines), run: async (page, h) => {
    await h.step(lines.a, h.login);
    await h.step(lines.b, async () => { await sleep(500); });
    await h.step(lines.c, nav(h, 'Renewals')); await h.step(lines.d, nav(h, 'Quotations')); await h.step(lines.e, nav(h, 'Vendor Pricing'));
    await h.step(lines.f, nav(h, 'Users & Access')); await h.step(lines.g, nav(h, 'Departments')); await h.step(lines.h, nav(h, 'Email Center'));
    await h.step(lines.i, nav(h, 'Notifications')); await h.step(lines.j, nav(h, 'Analytics'));
  } });
}

// 2 ─ Add a renewal
{
  const lines = {
    a: 'Let us add a renewal. First, sign in.',
    b: 'Open Renewals from the sidebar.',
    c: 'Click Add Renewal.',
    d: 'Choose the department the renewal belongs to.',
    e: 'Type the invoice number and the client name.',
    f: 'Choose the service. The list shows the services of that department.',
    g: 'Enter the contract value, the client email, who owns the renewal, and a contact number. Fields marked with a red star are required.',
    h: 'Finally, pick the renewal date, then click Save and Lock Record. The renewal now appears in your list, and reminders will go to the client automatically.',
  };
  await session('super_admin', 'add-renewal', { lines: Object.values(lines), run: async (page, h) => {
    await h.step(lines.a, h.login); await h.step(lines.b, nav(h, 'Renewals')); await h.step(lines.c, () => h.click('Add Renewal'));
    await h.step(lines.d, () => h.pickFrom('Department', 'Cloud Services'));
    await h.step(lines.e, async () => { await h.field('Invoice Number', 'INV-2026-501'); await h.field('Client Name', 'Sunrise Traders'); });
    await h.step(lines.f, () => h.pickFrom('Service Name', 'Google Workspace'));
    await h.step(lines.g, async () => { await h.field('Contract Value', '125000'); await h.field('Client Email', 'accounts@sunrise.example'); await h.field('Renewal owner', 'Priya'); await h.field('Contact number', '9876543210'); });
    await h.step(lines.h, async () => { await sleep(300); });
  } });
}

// 3 ─ Quotation
{
  const lines = {
    a: 'This video shows how to create and send a quotation. Sign in first.',
    b: 'Open Quotations. The ledger lists every quote you have sent and its status.',
    c: 'Click Create New Quote.',
    d: 'Choose an existing client. Their active services load automatically. You can also quote a new prospect.',
    e: 'Tick the services to include. Quantities and prices can be changed, and you can add extra line items. The totals update live.',
    f: 'Scroll down to write a cover note, review the financial summary, and preview the document. When you are happy, dispatch the quote. The client receives an email with a link to agree or ask for changes.',
  };
  await session('super_admin', 'quotation', { lines: Object.values(lines), run: async (page, h) => {
    await h.step(lines.a, h.login); await h.step(lines.b, nav(h, 'Quotations')); await h.step(lines.c, () => h.click('Create New Quote'));
    await h.step(lines.d, () => h.pickFrom('Select Client', 'Jetstream Software'));
    await h.step(lines.e, async () => { await sleep(1500); });
    await h.step(lines.f, async () => { await h.scroll(500); await sleep(1800); await h.scroll(500); });
  } });
}

// 4 ─ Add user
{
  const lines = {
    a: 'Here is how to add a team member. Sign in first.',
    b: 'Open Users and Access.',
    c: 'Click Add Team Member.',
    d: 'Type the full name and the email address of the new person.',
    e: 'Choose their department. The role is Team User by default; you can also choose Department Admin, CEO, or Infra Manager.',
    f: 'Leave the password empty and R M T creates a temporary one. The person must choose their own password the first time they sign in. Click Add Member to finish.',
  };
  await session('super_admin', 'add-user', { lines: Object.values(lines), run: async (page, h) => {
    await h.step(lines.a, h.login); await h.step(lines.b, nav(h, 'Users & Access')); await h.step(lines.c, () => h.click('Add Team Member'));
    await h.step(lines.d, async () => { await h.field('Full Name', 'Maya Patel'); await h.field('Email Address', 'maya.patel@example.com'); });
    await h.step(lines.e, () => h.pickFrom('Department Assignment', 'Cloud Services'));
    await h.step(lines.f, async () => { await sleep(500); });
  } });
}

// 5 ─ Reminder timeline
{
  const lines = {
    a: 'Now let us set up automatic renewal reminders. Sign in first.',
    b: 'Open the Email Center.',
    c: 'Go to the Renewal Timeline tab.',
    d: 'Choose the time of day your reminders go out, and your time zone. Reminders that fall due that day are held until that time, then sent once.',
    e: 'Each milestone says how many days before the renewal date an email goes out, and who receives it: the client, and optionally a copy to the department. You can have up to five reminders. Save the timeline when you are done.',
  };
  await session('super_admin', 'reminder-timeline', { lines: Object.values(lines), run: async (page, h) => {
    await h.step(lines.a, h.login); await h.step(lines.b, nav(h, 'Email Center')); await h.step(lines.c, () => h.click('Renewal Timeline'));
    await h.step(lines.d, async () => { await h.scroll(250); await sleep(1500); });
    await h.step(lines.e, async () => { await h.scroll(450); await sleep(1800); });
  } });
}

// 6 ─ Finance connection
{
  const lines = {
    a: 'This video connects your finance application to R M T. Sign in first.',
    b: 'Open Channel Integrations.',
    c: 'Go to the Finance and Accounting tab.',
    d: 'Click Add Application.',
    e: 'Choose your finance tool, for example Zoho Books. Tally, S A P and others can connect through a Custom R E S T option.',
    f: 'Enter the details from your finance tool: the organization I D, the client I D, the client secret, and the refresh token. The manual explains where to find each one.',
    g: 'Click Save and Activate, then Test connection. After that, quotations flow both ways and R M T reads invoice amounts and payments, but never sends invoices.',
  };
  await session('super_admin', 'finance-connect', { lines: Object.values(lines), run: async (page, h) => {
    await h.step(lines.a, h.login); await h.step(lines.b, nav(h, 'Channel Integrations')); await h.step(lines.c, () => h.click('Finance & Accounting'));
    await h.step(lines.d, () => h.click('Add Application'));
    await h.step(lines.e, () => h.click('Zoho Books', 'button'));
    await h.step(lines.f, async () => { await h.field('Organization ID', '60012345678'); await h.field('Client ID', '1000.ABCDEF'); });
    await h.step(lines.g, async () => { await sleep(500); });
  } });
}

await browser.close();
