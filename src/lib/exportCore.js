/*
 * exportCore — turns a table, as the user sees it (rows filtered and sorted, columns chosen and in their order), into a
 * file that opens correctly the first time. No dependencies, no DOM, so it also runs in Node tests.
 *
 *   csv(rows, cols, { sep: ',', bom: true, date: 'dmy' })  → { text, bytes, lines }
 *   xlsx(rows, cols, { date: 'dmy', freeze: true })         → Uint8Array (a real .xlsx)
 *   json(rows, cols, { indent: 2 })                         → text
 *   readCsv(text, sep) · readXlsx(bytes)                    → what a spreadsheet would read back
 *   verify(format, rows, cols, options, file)               → { ok, rows, cells, differences }
 *
 * · The XLSX is written by hand: an uncompressed ("stored") ZIP with its CRC-32 holding the content types, relations,
 *   workbook, styles, shared strings and one sheet. Numbers are numbers, dates are serial numbers (days since
 *   1899-12-30) with a date format, the header row is frozen and has filters. Elements follow the order the schema
 *   requires, which is what stops a spreadsheet asking to "repair" the file.
 * · The CSV follows RFC 4180: records end in CRLF, and any field holding the separator, quotes or line breaks is quoted
 *   with inner quotes doubled. With a semicolon the decimal is a comma (12,5); otherwise a dot (12.5). The BOM tells
 *   Excel the text is UTF-8 so ₹ and accents survive. Text starting with = + - @ gets a leading ' so a spreadsheet
 *   never runs it as a formula.
 * · The check uses nothing the writer used: it reads the file back (CSV with its own parser, XLSX by opening the ZIP,
 *   JSON with JSON.parse) and compares it cell by cell with the table.
 *
 * A column is { id, key, title, type: 'text' | 'int' | 'decimal' | 'date', width, get?(row) }; `key` is its JSON name and
 * `width` its spreadsheet width in characters. Dates are 'YYYY-MM-DD' strings (see isoDate).
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/* ───────────── values ───────────── */
export const cellValue = (row, col) => {
  const v = col.get ? col.get(row) : row[col.id];
  if (v == null || v === '') return '';
  if (col.type === 'int' || col.type === 'decimal') { const n = Number(v); return Number.isFinite(n) ? n : ''; }
  if (col.type === 'date') return isoDate(v);
  return String(v);
};
/* any date-ish value → 'YYYY-MM-DD' in local time (a date stored as UTC midnight of an IST day stays that day) */
export function isoDate(v) {
  if (!v) return '';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const d = v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/* ───────────── dates ───────────── */
const days = iso => { const p = iso.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000; };
export const dateSerial = iso => days(iso) + 25569;      // 1970-01-01 is day 25569 in a spreadsheet
export const serialDate = s => { const d = new Date(Math.round(s - 25569) * 86400000); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`; };
export const DATE_FORMATS = [
  { id: 'dmy', name: '14/10/2026', code: 'dd/mm/yyyy', note: 'day, month and year, as written in India' },
  { id: 'iso', name: '2026-10-14', code: 'yyyy-mm-dd', note: 'ISO 8601: sorts correctly even as text' },
  { id: 'long', name: '14 Oct 2026', code: 'd mmm yyyy', note: 'with the month in words' },
];
export function dateText(iso, fmt) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  if (fmt === 'dmy') return `${d}/${m}/${y}`;
  if (fmt === 'long') return `${+d} ${MONTHS[+m - 1]} ${y}`;
  return iso;
}
const dateCode = fmt => (DATE_FORMATS.find(f => f.id === fmt) || DATE_FORMATS[0]).code;

/* ───────────── numbers ───────────── */
const decimalComma = sep => sep === ';';                  // a semicolon frees the comma for decimals; otherwise a dot
export const numText = (n, comma) => { const s = String(n); return comma ? s.replace('.', ',') : s; };
export const numShow = n => Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });

/* ───────────── bytes ───────────── */
const enc = new TextEncoder(), dec = new TextDecoder('utf-8');
export const utf8 = s => enc.encode(s);
export const fromUtf8 = u => dec.decode(u);
function join(parts) {
  let n = 0; parts.forEach(p => { n += p.length; });
  const o = new Uint8Array(n); let k = 0;
  parts.forEach(p => { o.set(p, k); k += p.length; });
  return o;
}

/* ───────────── CRC-32 and an uncompressed ZIP ───────────── */
let CRC_TABLE = null;
export function crc32(u8) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC_TABLE[n] = c >>> 0; }
  }
  let c = 0xFFFFFFFF;
  for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1, DOS_TIME = 0;     // a fixed stamp: the same table gives the same bytes
export function zip(files) {
  const local = [], central = []; let pos = 0;
  files.forEach(f => {
    const name = utf8(f.name), crc = crc32(f.data), n = f.data.length;
    const L = new DataView(new ArrayBuffer(30));
    L.setUint32(0, 0x04034b50, true); L.setUint16(4, 20, true); L.setUint16(6, 0x0800, true); L.setUint16(8, 0, true);
    L.setUint16(10, DOS_TIME, true); L.setUint16(12, DOS_DATE, true); L.setUint32(14, crc, true);
    L.setUint32(18, n, true); L.setUint32(22, n, true); L.setUint16(26, name.length, true); L.setUint16(28, 0, true);
    const C = new DataView(new ArrayBuffer(46));
    C.setUint32(0, 0x02014b50, true); C.setUint16(4, 20, true); C.setUint16(6, 20, true); C.setUint16(8, 0x0800, true); C.setUint16(10, 0, true);
    C.setUint16(12, DOS_TIME, true); C.setUint16(14, DOS_DATE, true); C.setUint32(16, crc, true);
    C.setUint32(20, n, true); C.setUint32(24, n, true); C.setUint16(28, name.length, true);
    C.setUint32(42, pos, true);
    local.push(new Uint8Array(L.buffer), name, f.data);
    central.push(new Uint8Array(C.buffer), name);
    pos += 30 + name.length + n;
  });
  const cd = join(central);
  const F = new DataView(new ArrayBuffer(22));
  F.setUint32(0, 0x06054b50, true); F.setUint16(8, files.length, true); F.setUint16(10, files.length, true);
  F.setUint32(12, cd.length, true); F.setUint32(16, pos, true);
  return join(local.concat([cd, new Uint8Array(F.buffer)]));
}
/* reads a ZIP of stored entries (what zip() writes): { name: Uint8Array } */
export function readZip(u8) {
  const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), out = {};
  let end = u8.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Not a ZIP');
  const n = v.getUint16(end + 10, true); let p = v.getUint32(end + 16, true);
  for (let i = 0; i < n; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('Damaged central directory');
    const method = v.getUint16(p + 10, true), crc = v.getUint32(p + 16, true), size = v.getUint32(p + 24, true);
    const ln = v.getUint16(p + 28, true), le = v.getUint16(p + 30, true), lc = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
    const name = fromUtf8(u8.subarray(p + 46, p + 46 + ln));
    if (method !== 0) throw new Error(`Compressed entry: ${name}`);
    const start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
    const data = u8.subarray(start, start + size);
    if (crc32(data) !== crc) throw new Error(`CRC mismatch in ${name}`);
    out[name] = data; p += 46 + ln + le + lc;
  }
  return out;
}

/* ───────────── CSV (RFC 4180) ───────────── */
export const SEPARATORS = { ',': 'comma', ';': 'semicolon', '\t': 'tab' };
const field = (s, sep) => (s.indexOf(sep) >= 0 || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
// a text cell a spreadsheet would run as a formula is written with a leading apostrophe
export const guardText = s => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s);
export function csvCell(row, col, o) {
  const v = cellValue(row, col);
  if (col.type === 'date') return field(dateText(v, o.date), o.sep);
  if (col.type === 'text') return field(guardText(v), o.sep);
  return field(v === '' ? '' : numText(v, decimalComma(o.sep)), o.sep);
}
export function csv(rows, cols, op) {
  const o = { sep: ',', bom: true, date: 'dmy', ...op };
  const lines = [cols.map(c => field(c.title, o.sep)).join(o.sep)];
  rows.forEach(r => lines.push(cols.map(c => csvCell(r, c, o)).join(o.sep)));
  const text = `${lines.join('\r\n')}\r\n`;
  const body = utf8(text);
  return { text, bytes: o.bom ? join([Uint8Array.of(0xEF, 0xBB, 0xBF), body]) : body, lines };
}
export function readCsv(text, sep) {
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const out = []; let row = [], c = '', q = false, i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { c += '"'; i += 2; continue; } q = false; i++; continue; }
      c += ch; i++; continue;
    }
    if (ch === '"') { q = true; i++; continue; }
    if (ch === sep) { row.push(c); c = ''; i++; continue; }
    if (ch === '\r' || ch === '\n') {
      row.push(c); c = ''; out.push(row); row = [];
      if (ch === '\r' && text[i + 1] === '\n') i++;
      i++; continue;
    }
    c += ch; i++;
  }
  if (c !== '' || row.length) { row.push(c); out.push(row); }
  return out;
}

/* ───────────── JSON ───────────── */
export function json(rows, cols, op) {
  const o = { indent: 2, ...op };
  const list = rows.map(r => { const x = {}; cols.forEach(c => { const v = cellValue(r, c); x[c.key] = v === '' && c.type !== 'text' ? null : v; }); return x; });
  return JSON.stringify(list, null, o.indent || 0);
}

/* ───────────── XLSX ───────────── */
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const clean = s => String(s).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');   // what XML 1.0 forbids
export const colLetter = i => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
/* cellXfs: 0 normal, 1 header left, 2 integer, 3 decimal, 4 date, 5 wrapped text, 6 header right */
function styles(fmt) {
  return `${XML}<styleSheet xmlns="${NS}">` +
    `<numFmts count="1"><numFmt numFmtId="164" formatCode="${esc(dateCode(fmt))}"/></numFmts>` +
    '<fonts count="2"><font><sz val="11"/><color rgb="FF1A0F24"/><name val="Calibri"/><family val="2"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font></fonts>' +
    '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF611C69"/><bgColor indexed="64"/></patternFill></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="7">' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"><alignment vertical="top"/></xf>' +
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>' +
    '<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf>' +
    '<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf>' +
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>' +
    '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
}
export function xlsx(rows, cols, op) {
  const o = { date: 'dmy', freeze: true, widths: true, sheet: 'Export', ...op };
  const strings = [], index = new Map();
  let uses = 0;                                                  // how many cells point at a shared string (sst count)
  const share = s => { uses++; s = clean(s); let k = index.get(s); if (k == null) { k = strings.length; strings.push(s); index.set(s, k); } return k; };
  const sheet = [];
  // row 1: the titles; text columns left-aligned, numbers and dates right-aligned, like their columns
  sheet.push(`<row r="1" ht="22" customHeight="1">${cols.map((c, j) => `<c r="${colLetter(j)}1" s="${c.type === 'text' ? 1 : 6}" t="s"><v>${share(c.title)}</v></c>`).join('')}</row>`);
  rows.forEach((row, i) => {
    const r = i + 2; let x = `<row r="${r}">`;
    cols.forEach((c, j) => {
      const v = cellValue(row, c);
      if (v === '') return;                                      // empty cell: not written
      const ref = colLetter(j) + r;
      if (c.type === 'text') x += `<c r="${ref}" s="${/\n/.test(v) ? 5 : 0}" t="s"><v>${share(v)}</v></c>`;
      else if (c.type === 'date') x += `<c r="${ref}" s="4"><v>${dateSerial(v)}</v></c>`;
      else x += `<c r="${ref}" s="${c.type === 'int' ? 2 : 3}"><v>${v}</v></c>`;
    });
    sheet.push(`${x}</row>`);
  });
  const ref = `A1:${colLetter(cols.length - 1)}${rows.length + 1}`;
  const sheetXml = `${XML}<worksheet xmlns="${NS}"><dimension ref="${ref}"/>` +
    `<sheetViews><sheetView workbookViewId="0">${o.freeze ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/>' : '<selection activeCell="A1" sqref="A1"/>'}</sheetView></sheetViews>` +
    '<sheetFormatPr defaultRowHeight="15"/>' +
    (o.widths ? `<cols>${cols.map((c, j) => `<col min="${j + 1}" max="${j + 1}" width="${c.width || 14}" customWidth="1"/>`).join('')}</cols>` : '') +
    `<sheetData>${sheet.join('')}</sheetData>` +
    (o.freeze ? `<autoFilter ref="${ref}"/>` : '') +
    '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>';
  const shared = `${XML}<sst xmlns="${NS}" count="${uses}" uniqueCount="${strings.length}">${strings.map(s => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join('')}</sst>`;
  const book = `${XML}<workbook xmlns="${NS}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    '<bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="12000"/></bookViews>' +
    `<sheets><sheet name="${esc(o.sheet)}" sheetId="1" r:id="rId1"/></sheets>` +
    (o.freeze ? `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${esc(o.sheet)}'!$A$1:$${colLetter(cols.length - 1)}$${rows.length + 1}</definedName></definedNames>` : '') +
    '</workbook>';
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const types = `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>';
  const rootRels = `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const bookRels = `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/>` +
    `<Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/>` +
    `<Relationship Id="rId3" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`;
  return zip([
    { name: '[Content_Types].xml', data: utf8(types) },
    { name: '_rels/.rels', data: utf8(rootRels) },
    { name: 'xl/workbook.xml', data: utf8(book) },
    { name: 'xl/_rels/workbook.xml.rels', data: utf8(bookRels) },
    { name: 'xl/styles.xml', data: utf8(styles(o.date)) },
    { name: 'xl/sharedStrings.xml', data: utf8(shared) },
    { name: 'xl/worksheets/sheet1.xml', data: utf8(sheetXml) },
  ]);
}
const letterCol = l => { let n = 0; for (let i = 0; i < l.length; i++) n = n * 26 + (l.charCodeAt(i) - 64); return n - 1; };
const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&');

/* the sheet read back: rows of cells { t: 'text' | 'number' | 'date', v, ref } (empty cells are missing) */
export function readXlsx(u8) {
  const z = readZip(u8);
  const read = n => { if (!z[n]) throw new Error(`Missing ${n}`); return fromUtf8(z[n]); };
  read('[Content_Types].xml');
  const st = read('xl/styles.xml');
  const custom = {};
  (st.match(/<numFmt [^>]*\/>/g) || []).forEach(m => { custom[/numFmtId="(\d+)"/.exec(m)[1]] = unesc(/formatCode="([^"]*)"/.exec(m)[1]); });
  const xfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(st)[1].match(/<xf [^>]*>/g) || [];
  const isDate = xfs.map(x => {
    const id = /numFmtId="(\d+)"/.exec(x)[1];
    if (custom[id]) return /[ymd]/i.test(custom[id].replace(/\[[^\]]*\]|"[^"]*"/g, ''));
    return +id >= 14 && +id <= 22;
  });
  const shared = [];
  (read('xl/sharedStrings.xml').match(/<si>[\s\S]*?<\/si>/g) || []).forEach(si => {
    shared.push(unesc((si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map(t => t.replace(/<[^>]+>/g, '')).join('')));
  });
  const sheetX = read('xl/worksheets/sheet1.xml');
  const name = unesc(/<sheet name="([^"]*)"/.exec(read('xl/workbook.xml'))[1]);
  const rows = [];
  (sheetX.match(/<row [^>]*>[\s\S]*?<\/row>|<row [^>]*\/>/g) || []).forEach(rx => {
    const nr = +/ r="(\d+)"/.exec(rx)[1] - 1, row = [];
    (rx.match(/<c [^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || []).forEach(cx => {
      const ref = / r="([A-Z]+)(\d+)"/.exec(cx), j = letterCol(ref[1]);
      const s = / s="(\d+)"/.exec(cx), t = / t="(\w+)"/.exec(cx), v = /<v>([\s\S]*?)<\/v>/.exec(cx);
      if (!v) return;
      if (t && t[1] === 's') row[j] = { t: 'text', v: shared[+v[1]], ref: ref[1] + ref[2] };
      else if (isDate[s ? +s[1] : 0]) row[j] = { t: 'date', v: serialDate(+v[1]), serial: +v[1], ref: ref[1] + ref[2] };
      else row[j] = { t: 'number', v: +v[1], ref: ref[1] + ref[2] };
    });
    rows[nr] = row;
  });
  return { sheet: name, rows: Array.from(rows, r => r || []) };
}

/* ───────────── preview of a sheet: what each cell will show ───────────── */
export function sheetCells(rows, cols, op) {
  const o = { date: 'dmy', ...op };
  return rows.map(r => cols.map(c => {
    const v = cellValue(r, c);
    if (c.type === 'text') return { type: 'text', text: v, value: v };
    if (v === '') return { type: 'empty', text: '', value: '' };
    if (c.type === 'date') return { type: 'date', text: dateText(v, o.date), value: dateSerial(v) };
    return { type: 'number', text: numShow(v), value: v };
  }));
}

/* ───────────── copy as table: HTML and plain text together ───────────── */
const shown = (r, c, o) => { const v = cellValue(r, c); return c.type === 'date' ? dateText(v, o.date) : c.type === 'text' ? v : v === '' ? '' : numShow(v); };
export function tableHtml(rows, cols, op) {
  const o = { date: 'dmy', ...op }, al = c => (c.type === 'text' ? '' : ' style="text-align:right"');
  return `<table><thead><tr>${cols.map(c => `<th${al(c)}>${esc(c.title)}</th>`).join('')}</tr></thead><tbody>` +
    rows.map(r => `<tr>${cols.map(c => `<td${al(c)}>${esc(shown(r, c, o)).replace(/\n/g, '<br>')}</td>`).join('')}</tr>`).join('') + '</tbody></table>';
}
export function tableText(rows, cols, op) {
  const o = { date: 'dmy', ...op }, flat = s => String(s).replace(/[\t\r\n]+/g, ' ');
  return [cols.map(c => c.title).join('\t')].concat(rows.map(r => cols.map(c => { const v = cellValue(r, c); return c.type === 'text' ? flat(v) : c.type === 'date' ? dateText(v, o.date) : v; }).join('\t'))).join('\n');
}

/* ───────────── the round-trip check ───────────── */
/* Reads the file just written and compares it with the table: how many rows come back identical and, if not, the first
   differences (row, column, expected, read). */
export function verify(format, rows, cols, op, file) {
  const diff = [], o = { sep: ',', date: 'dmy', ...op };
  const note = (i, j, expected, got) => { if (diff.length < 6) diff.push({ row: i + 1, column: cols[j] ? cols[j].title : j, expected, got }); };
  let read = 0;
  try {
    if (format === 'csv') {
      const t = readCsv(fromUtf8(file.bytes), o.sep), comma = decimalComma(o.sep);
      read = Math.max(0, t.length - 1);
      if (t.length !== rows.length + 1) note(0, 0, `${rows.length + 1} records`, `${t.length} records`);
      cols.forEach((c, j) => { if ((t[0] || [])[j] !== c.title) note(-1, j, c.title, (t[0] || [])[j]); });
      rows.forEach((r, i) => cols.forEach((c, j) => {
        const got = (t[i + 1] || [])[j], v = cellValue(r, c);
        if (c.type === 'text') { if (got !== guardText(v)) note(i, j, v, got); }
        else if (c.type === 'date') { if (got !== dateText(v, o.date)) note(i, j, dateText(v, o.date), got); }
        else { const num = got === '' || got == null ? '' : +(comma ? got.replace(',', '.') : got); if (num !== v) note(i, j, v, got); }
      }));
    } else if (format === 'xlsx') {
      const h = readXlsx(file.bytes);
      read = Math.max(0, h.rows.length - 1);
      if (h.rows.length !== rows.length + 1) note(0, 0, `${rows.length + 1} rows`, `${h.rows.length} rows`);
      cols.forEach((c, j) => { const x = (h.rows[0] || [])[j]; if (!x || x.v !== c.title) note(-1, j, c.title, x && x.v); });
      rows.forEach((r, i) => cols.forEach((c, j) => {
        const x = (h.rows[i + 1] || [])[j], v = cellValue(r, c);
        if (v === '') { if (x) note(i, j, '', x.v); return; }
        const t = c.type === 'text' ? 'text' : c.type === 'date' ? 'date' : 'number';
        if (!x || x.t !== t || x.v !== (c.type === 'text' ? clean(v) : v)) note(i, j, v, x ? `${x.t}:${x.v}` : 'empty');
      }));
    } else {
      const l = JSON.parse(file.text);
      read = l.length;
      if (l.length !== rows.length) note(0, 0, `${rows.length} objects`, `${l.length} objects`);
      rows.forEach((r, i) => cols.forEach((c, j) => {
        const v = cellValue(r, c), want = v === '' && c.type !== 'text' ? null : v;
        if (!l[i] || l[i][c.key] !== want) note(i, j, want, l[i] && l[i][c.key]);
      }));
    }
  } catch (e) { diff.push({ row: 0, column: '', expected: 'a readable file', got: String(e.message || e) }); }
  return { ok: diff.length === 0, rows: read, columns: cols.length, cells: read * cols.length, differences: diff };
}

/* ───────────── all together: what the button downloads ───────────── */
export const MIME = {
  csv: 'text/csv;charset=utf-8', json: 'application/json;charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};
export function generate(format, rows, cols, op) {
  const o = { sep: ',', bom: true, date: 'dmy', freeze: true, widths: true, indent: 2, ...op };
  if (format === 'csv') { const c = csv(rows, cols, o); return { format, bytes: c.bytes, text: c.text, lines: c.lines, mime: MIME.csv }; }
  if (format === 'json') { const t = json(rows, cols, o); return { format, bytes: utf8(t), text: t, mime: MIME.json }; }
  return { format, bytes: xlsx(rows, cols, o), mime: MIME.xlsx };
}
export function fileSize(n) {
  if (n < 1000) return `${n} B`;
  const k = n / 1024;
  if (k < 1024) return `${k < 10 ? (Math.round(k * 10) / 10) : Math.round(k)} KB`;
  return `${(k / 1024).toFixed(1)} MB`;
}
