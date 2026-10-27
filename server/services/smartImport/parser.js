// Reads an uploaded file of (almost) any kind into sheets of plain rows: [[cell, cell, ...], ...]
import path from 'path';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);

export const MAX_ROWS = 50000;
export const SUPPORTED = ['csv', 'tsv', 'txt', 'json', 'xlsx', 'xlsm', 'html', 'htm', 'xls', 'docx', 'pdf', 'xml'];

const decodeEntities = (s) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));

export function decodeText(buf) {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return buf.slice(2).toString('utf16le');
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) { const sw = Buffer.from(buf.slice(2)); sw.swap16(); return sw.toString('utf16le'); }
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return buf.slice(3).toString('utf8');
  const utf8 = buf.toString('utf8');
  if (!utf8.includes('�')) return utf8;
  return new TextDecoder('windows-1252').decode(buf);
}

function sniffDelimiter(text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim()).slice(0, 15);
  let best = null, bestScore = 0;
  for (const d of [',', ';', '\t', '|']) {
    const counts = lines.map(l => { let n = 0, q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === d && !q) n++; } return n; });
    const nonZero = counts.filter(c => c > 0);
    if (nonZero.length < Math.max(2, lines.length * 0.5)) continue;
    const mode = nonZero.sort((a, b) => a - b)[Math.floor(nonZero.length / 2)];
    const consistent = counts.filter(c => c === mode).length / lines.length;
    const score = consistent * mode;
    if (score > bestScore) { bestScore = score; best = d; }
  }
  return best;
}

export function parseDelimited(text, delimiter) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"' && cell === '') q = true;
    else if (ch === delimiter) { row.push(cell.trim()); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell.trim()); rows.push(row); row = []; cell = '';
      if (rows.length > MAX_ROWS + 50) break;
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows;
}

function fromText(text) {
  const d = sniffDelimiter(text);
  if (d) return parseDelimited(text, d);
  // Text exported from PDFs / Word: columns separated by runs of spaces
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  return lines.map(l => l.split(/\s{2,}|\t+| \| /).map(c => c.trim()));
}

function fromJson(text) {
  let data = JSON.parse(text);
  const findArray = (o, depth = 0) => {
    if (Array.isArray(o) && o.length && typeof o[0] === 'object') return o;
    if (o && typeof o === 'object' && depth < 3) for (const v of Object.values(o)) { const f = findArray(v, depth + 1); if (f) return f; }
    return null;
  };
  const arr = findArray(data);
  if (!arr) throw new Error('This JSON file has no list of records in it.');
  const flat = (o, pre = '', out = {}) => { for (const [k, v] of Object.entries(o || {})) { if (v && typeof v === 'object' && !Array.isArray(v)) flat(v, `${pre}${k}.`, out); else out[`${pre}${k}`] = Array.isArray(v) ? v.join('; ') : v; } return out; };
  const objs = arr.map(o => flat(o));
  const keys = [...new Set(objs.flatMap(o => Object.keys(o)))];
  return [keys, ...objs.map(o => keys.map(k => o[k] ?? ''))];
}

function tablesFromHtml(html) {
  const tables = [];
  const tblRe = /<table[\s\S]*?<\/table>/gi;
  for (const t of html.match(tblRe) || []) {
    const rows = [];
    for (const tr of t.match(/<tr[\s\S]*?<\/tr>/gi) || []) {
      const cells = (tr.match(/<t[hd][\s\S]*?<\/t[hd]>/gi) || []).map(c => decodeEntities(c.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim());
      if (cells.length) rows.push(cells);
    }
    if (rows.length) tables.push(rows);
  }
  return tables;
}

async function fromXlsx(buf) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const sheets = [];
  wb.eachSheet((ws) => {
    if (ws.state && ws.state !== 'visible') return;
    const rows = [];
    ws.eachRow({ includeEmpty: true }, (row) => {
      if (rows.length > MAX_ROWS + 50) return;
      const out = [];
      for (let c = 1; c <= Math.max(row.cellCount, ws.columnCount || 0); c++) {
        let v = row.getCell(c).value;
        if (v && typeof v === 'object') {
          if (v instanceof Date) v = `${v.getUTCFullYear()}-${String(v.getUTCMonth() + 1).padStart(2, '0')}-${String(v.getUTCDate()).padStart(2, '0')}`;
          else if (v.richText) v = v.richText.map(t => t.text).join('');
          else if ('result' in v) v = v.result instanceof Date ? v.result.toISOString().slice(0, 10) : v.result;
          else if (v.text) v = v.text;
          else if (v.error) v = '';
          else v = String(v);
        }
        out.push(typeof v === 'string' ? v.trim() : (v ?? ''));
      }
      rows.push(out);
    });
    if (rows.length) sheets.push({ name: ws.name, rows });
  });
  return sheets;
}

async function fromDocx(buf) {
  const mammoth = require('mammoth');
  const { value: html } = await mammoth.convertToHtml({ buffer: buf });
  const tables = tablesFromHtml(html);
  if (tables.length) return tables.map((rows, i) => ({ name: `Table ${i + 1}`, rows }));
  const { value: text } = await mammoth.extractRawText({ buffer: buf });
  return [{ name: 'Document text', rows: fromText(text) }];
}

// Rebuilds table rows from the position of each text fragment, so columns survive even when the PDF has no tab/space between them.
async function fromPdf(buf) {
  const pdfParse = require('pdf-parse/lib/pdf-parse.js');
  const pageRows = [];
  const pagerender = async (pageData) => {
    const tc = await pageData.getTextContent({ normalizeWhitespace: true, disableCombineTextItems: true });
    const items = tc.items.filter(i => i.str && i.str.trim()).map(i => ({ s: i.str, x: i.transform[4], y: Math.round(i.transform[5]), w: i.width || i.str.length * 4, h: Math.abs(i.transform[3]) || 10 }));
    const lines = [];
    for (const it of items.sort((a, b) => b.y - a.y || a.x - b.x)) {
      const line = lines.find(l => Math.abs(l.y - it.y) <= Math.max(2, it.h * 0.35));
      if (line) line.items.push(it); else lines.push({ y: it.y, items: [it] });
    }
    for (const l of lines) {
      l.items.sort((a, b) => a.x - b.x);
      const cells = []; let cur = null, lastEnd = 0;
      for (const it of l.items) {
        const gap = it.x - lastEnd;
        const charW = it.w / Math.max(1, it.s.length);
        if (cur && gap < Math.max(charW * 2.2, 3)) cur.s += (gap > charW * 0.4 ? ' ' : '') + it.s; else { cur = { s: it.s }; cells.push(cur); }
        lastEnd = it.x + it.w;
      }
      pageRows.push(cells.map(c => c.s.trim()));
    }
    return '';
  };
  const out = await pdfParse(buf, { pagerender });
  const rows = pageRows.filter(r => r.some(Boolean));
  if (rows.length < 2) throw new Error('This PDF has no readable text (it looks like a scanned image). Please upload the original Excel/CSV, or a text-based PDF.');
  return [{ name: `PDF text (${out.numpages} page${out.numpages === 1 ? '' : 's'})`, rows, best_effort: true }];
}

export function detectType(buf, fileName) {
  const ext = path.extname(fileName || '').toLowerCase().replace('.', '');
  const head = buf.slice(0, 8);
  if (head[0] === 0x50 && head[1] === 0x4b) return ext === 'docx' ? 'docx' : 'xlsx';
  if (head.slice(0, 4).toString() === '%PDF') return 'pdf';
  if (head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0) return 'xls';
  const peek = buf.slice(0, 2048).toString('utf8').trimStart().toLowerCase();
  if (/^<(!doctype|html|table|\?xml)/.test(peek) && (peek.includes('<table') || peek.includes('<tr') || peek.includes('<html'))) return 'html';
  if (/^[{[]/.test(peek)) return 'json';
  if (['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'tif', 'tiff'].includes(ext)) return 'image';
  if (head[0] === 0x89 || (head[0] === 0xff && head[1] === 0xd8)) return 'image';
  return ext === 'tsv' ? 'tsv' : 'csv';
}

export async function parseFile(buf, fileName) {
  const type = detectType(buf, fileName);
  let sheets;
  switch (type) {
    case 'xlsx': sheets = await fromXlsx(buf); break;
    case 'docx': sheets = await fromDocx(buf); break;
    case 'pdf': sheets = await fromPdf(buf); break;
    case 'json': sheets = [{ name: 'JSON', rows: fromJson(decodeText(buf)) }]; break;
    case 'html': { const t = tablesFromHtml(decodeText(buf)); if (!t.length) throw new Error('No table was found in this HTML file.'); sheets = t.map((rows, i) => ({ name: `Table ${i + 1}`, rows })); break; }
    case 'xls': throw Object.assign(new Error('Old binary Excel (.xls) files cannot be read directly. Open it in Excel and use Save As → .xlsx or .csv, then upload again.'), { code: 'LEGACY_XLS' });
    case 'image': throw Object.assign(new Error('Images and photographed documents need OCR, which is not enabled. Please upload Excel, CSV, Word, PDF (text) or JSON.'), { code: 'IMAGE' });
    default: sheets = [{ name: 'Sheet 1', rows: fromText(decodeText(buf)) }];
  }
  sheets = sheets.map(s => ({ ...s, rows: s.rows.slice(0, MAX_ROWS + 50) })).filter(s => s.rows.some(r => r.some(c => String(c ?? '').trim() !== '')));
  if (!sheets.length) throw new Error('No data could be found in this file.');
  return { type, sheets };
}
