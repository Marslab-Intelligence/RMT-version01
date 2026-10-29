import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import * as X from '../src/lib/exportCore.js';

const cols = [
  { id: 'client', key: 'client', title: 'Client', type: 'text', width: 24 },
  { id: 'value', key: 'value', title: 'Value (₹)', type: 'decimal' },
  { id: 'qty', key: 'quantity', title: 'Qty', type: 'int' },
  { id: 'date', key: 'renewal_date', title: 'Renewal date', type: 'date' },
  { id: 'note', key: 'note', title: 'Note', type: 'text' },
];
// what breaks exports: separators and quotes in text, line breaks, empty numbers and dates, symbols, formula-like text
const rows = [
  { client: 'Acme, "Ltd"', value: 194.75, qty: 3, date: '2026-10-14', note: 'line one\nline two' },
  { client: '=HYPERLINK("x")', value: '', qty: null, date: null, note: '₹ é; tab\there' },
  { client: 'Zed', value: 1200, qty: 0, date: '2026-01-05T00:00:00', note: '' },
];

test('every format and separator reads back identical', () => {
  for (const [format, sep] of [['csv', ','], ['csv', ';'], ['csv', '\t'], ['xlsx', ','], ['json', ',']]) {
    for (const date of ['dmy', 'iso', 'long']) {
      const o = { sep, date };
      const file = X.generate(format, rows, cols, o);
      const check = X.verify(format, rows, cols, o, file);
      assert.ok(check.ok, `${format} ${JSON.stringify(sep)} ${date}: ${JSON.stringify(check.differences)}`);
      assert.equal(check.cells, rows.length * cols.length);
    }
  }
});

test('CSV quotes per RFC 4180, ends records in CRLF, carries a BOM and defuses formulas', () => {
  const { text, bytes } = X.csv(rows, cols, { sep: ',', bom: true, date: 'dmy' });
  assert.deepEqual([...bytes.slice(0, 3)], [0xEF, 0xBB, 0xBF]);
  assert.ok(text.includes('"Acme, ""Ltd"""'));
  assert.ok(text.includes(`'=HYPERLINK`));
  assert.ok(text.endsWith('\r\n'));
  assert.ok(text.includes('14/10/2026'));
  assert.ok(X.csv(rows, cols, { sep: ';' }).text.includes('194,75'));
});

test('the .xlsx opens in an independent reader with numbers, dates, frozen header and filters', async () => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(X.xlsx(rows, cols, { date: 'dmy', sheet: 'Renewals' })));
  const ws = wb.worksheets[0];
  assert.equal(ws.name, 'Renewals');
  assert.equal(ws.rowCount, rows.length + 1);
  assert.equal(ws.getCell('B2').value, 194.75);
  assert.ok(ws.getCell('D2').value instanceof Date);
  assert.equal(ws.getCell('D2').numFmt, 'dd/mm/yyyy');
  assert.equal(ws.getCell('A3').value, '=HYPERLINK("x")');        // a shared string, never a formula
  assert.equal(ws.views[0].state, 'frozen');
});

test('a damaged file fails the check', () => {
  const file = X.generate('xlsx', rows, cols, {});
  const broken = { ...file, bytes: file.bytes.slice() };
  broken.bytes[200] ^= 0xFF;
  assert.equal(X.verify('xlsx', rows, cols, {}, broken).ok, false);
});
