import puppeteer from 'puppeteer';
import path from 'path';

const ARTIFACTS_DIR = '/home/sameer/.gemini/antigravity-ide/brain/1cefc65f-90cd-4ee2-8d18-c53f965ed8d0';
const BASE_URL = 'http://localhost:3001';

const mode = process.argv[2] || 'before'; // 'before' or 'after'

async function run() {
  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--window-size=1440,900']
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });

  try {
    console.log('Navigating to login page...');
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
    await new Promise(r => setTimeout(r, 1000));

    // Authenticate via demo endpoint in evaluate
    await page.evaluate(async () => {
      const res = await fetch('/api/auth/demo/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: 9 })
      });
      const data = await res.json();
      localStorage.setItem('auth_token', data.token);
      localStorage.setItem('auth_user', JSON.stringify(data.user));
    });

    // 1. Pricing Page - Light Mode
    console.log('1. Pricing - Light Mode...');
    await page.evaluate(() => {
      localStorage.setItem('theme', 'light');
      document.documentElement.classList.remove('dark');
    });
    await page.goto(`${BASE_URL}/pricing`, { waitUntil: 'networkidle2' });
    await new Promise(r => setTimeout(r, 2000));
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, `pricing_${mode}_light.png`), fullPage: false });

    // 2. Pricing Page - Dark Mode
    console.log('2. Pricing - Dark Mode...');
    await page.evaluate(() => {
      localStorage.setItem('theme', 'dark');
      document.documentElement.classList.add('dark');
    });
    await new Promise(r => setTimeout(r, 1200));
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, `pricing_${mode}_dark.png`), fullPage: false });

    // 3. Renewals Page - Dark Mode
    console.log('3. Renewals - Dark Mode...');
    await page.goto(`${BASE_URL}/renewals`, { waitUntil: 'networkidle2' });
    await page.evaluate(() => {
      localStorage.setItem('theme', 'dark');
      document.documentElement.classList.add('dark');
    });
    await new Promise(r => setTimeout(r, 2000));
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, `renewals_${mode}_dark.png`), fullPage: false });

    // 4. Renewals Page - Light Mode
    console.log('4. Renewals - Light Mode...');
    await page.evaluate(() => {
      localStorage.setItem('theme', 'light');
      document.documentElement.classList.remove('dark');
    });
    await new Promise(r => setTimeout(r, 1200));
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, `renewals_${mode}_light.png`), fullPage: false });

    console.log(`Successfully captured all ${mode} screenshots!`);
  } catch (err) {
    console.error('Capture error:', err);
  } finally {
    await browser.close();
  }
}

run();
