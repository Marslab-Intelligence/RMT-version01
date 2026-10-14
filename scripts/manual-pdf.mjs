// Renders the user manual to a PDF:  node scripts/manual-pdf.mjs [baseUrl] [out.pdf]
import { createRequire } from 'node:module';
const puppeteer = createRequire(import.meta.url)('puppeteer');
const url = `${process.argv[2] || 'http://localhost:3002'}/user-manual/`;
const out = process.argv[3] || 'public/user-manual/RMT_User_Manual.pdf';
const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const p = await b.newPage();
await p.goto(url, { waitUntil: 'networkidle2' });
await p.evaluate(async () => { document.documentElement.dataset.theme = 'light'; document.querySelectorAll('img').forEach((i) => (i.loading = 'eager')); await Promise.all([...document.images].map((i) => i.complete ? 1 : new Promise((r) => { i.onload = i.onerror = r; }))); });
await p.pdf({ path: out, format: 'A4', printBackground: true, margin: { top: '14mm', bottom: '14mm', left: '12mm', right: '12mm' } });
await b.close();
console.log('wrote', out);
