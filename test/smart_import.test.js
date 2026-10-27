import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFile } from '../server/services/smartImport/parser.js';
import { locateTable, mapColumns } from '../server/services/smartImport/mapper.js';
import { buildPreview } from '../server/services/smartImport/build.js';
import { parseDate, parseMoney, parseEmails, parsePhone, parsePlan, normName, detectDayFirst } from '../server/services/smartImport/normalize.js';

const scan = async (buf, name) => {
  const p = await parseFile(Buffer.isBuffer(buf) ? buf : Buffer.from(buf), name);
  const t = locateTable(p.sheets[0].rows);
  const cols = mapColumns(t.headers, t.data);
  const mapping = {}; cols.forEach(c => { if (c.field) mapping[c.index] = c.field; });
  return { t, cols, mapping, p };
};
const ctx = (extra = {}) => ({ categories: [{ id: 1, name: 'Microsoft 365' }, { id: 2, name: 'Antivirus' }], existing: [], userName: 'Tester', today: '2026-06-01', ...extra });

test('dates: many formats and day/month detection', () => {
  assert.equal(parseDate('15/03/2026').iso, '2026-03-15');
  assert.equal(parseDate('03/04/2026', true).iso, '2026-04-03');
  assert.equal(parseDate('03/04/2026', false).iso, '2026-03-04');
  assert.equal(parseDate('15-Mar-26').iso, '2026-03-15');
  assert.equal(parseDate('March 15, 2026').iso, '2026-03-15');
  assert.equal(parseDate('2026-03-15T10:00:00Z').iso, '2026-03-15');
  assert.equal(parseDate(46100).iso, '2026-03-19');
  assert.equal(parseDate('31/02/2026'), null);
  assert.equal(parseDate('garbage'), null);
  assert.equal(detectDayFirst(['13/01/2026', '02/03/2026']).dayFirst, true);
  assert.equal(detectDayFirst(['01/13/2026']).dayFirst, false);
});

test('money, phone, email, plan, names', () => {
  assert.equal(parseMoney('₹1,20,000'), 120000);
  assert.equal(parseMoney('1.5 lakh'), 150000);
  assert.equal(parseMoney('2 Cr'), 20000000);
  assert.equal(parseMoney('Rs. 45k'), 45000);
  assert.equal(parseMoney('(500)'), -500);
  assert.equal(parseMoney('1.234,50'), 1234.5);
  assert.equal(parseMoney('abc'), null);
  assert.equal(parsePhone(9876543210), '9876543210');
  assert.equal(parsePhone('12'), null);
  assert.deepEqual(parseEmails('A@gmial.com').emails, ['a@gmail.com']);
  assert.equal(parseEmails('not-an-email').invalid, 'not-an-email');
  assert.equal(parseEmails('a@x.com; b@y.com').emails.length, 2);
  assert.deepEqual(parsePlan('12 months'), { plan_period: 'yearly_plan', plan_duration: 1 });
  assert.deepEqual(parsePlan('2 years'), { plan_period: 'yearly_plan', plan_duration: 2 });
  assert.equal(normName('ACME Pvt. Ltd.'), normName('Acme Private Limited'));
});

test('header row is found under a title block; totals row dropped; columns matched in any order', async () => {
  const { t, cols } = await scan('Report\n\nExpires,Customer,Email Address,Total Amount\n10/10/2027,Acme,a@acme.com,5000\nTotal,,,5000\n', 'x.csv');
  assert.equal(t.headerRowIndex, 2);
  assert.equal(t.data.length, 1);
  const f = Object.fromEntries(cols.map(c => [c.header, c.field]));
  assert.equal(f['Expires'], 'renewal_date'); assert.equal(f['Customer'], 'client_name'); assert.equal(f['Email Address'], 'client_email'); assert.equal(f['Total Amount'], 'value');
});

test('unnamed columns are recognised from their contents', async () => {
  const { cols } = await scan('A,B,C,D\nAcme,a@acme.com,10/10/2027,9876543210\nBeta,b@beta.com,11/11/2027,9123456780\nGamma,c@gamma.com,12/12/2027,9000000000\n', 'x.csv');
  const f = Object.fromEntries(cols.map(c => [c.header, c.field]));
  assert.equal(f.B, 'client_email'); assert.equal(f.C, 'renewal_date'); assert.equal(f.D, 'contact_number');
});

test('semicolon CSV, windows-1252 encoding and JSON are read', async () => {
  const semi = await scan('Client;Service;Renewal Date;Email\nZoë Ltd;Antivirus;10/10/2027;z@z.com\n', 's.csv');
  assert.equal(semi.t.data.length, 1);
  const latin = await scan(Buffer.from('Client,Service,Renewal Date,Email\nCaf\xe9 Ltd,Antivirus,10/10/2027,c@c.com\n', 'latin1'), 'l.csv');
  assert.equal(latin.t.data[0].cells[0], 'Café Ltd');
  const json = await scan(JSON.stringify({ data: [{ company: 'J Ltd', expiry_date: '2027-01-01', email: 'j@j.com', contract: { amount: '5000' } }] }), 'j.json');
  assert.equal(json.t.data.length, 1);
  assert.ok(Object.values(json.mapping).includes('renewal_date'));
});

test('HTML table and sideways layouts', async () => {
  const html = await scan('<html><table><tr><th>Client</th><th>Expiry</th><th>Email</th></tr><tr><td>H Ltd</td><td>01/02/2027</td><td>h@h.com</td></tr></table></html>', 'x.xls');
  assert.equal(html.p.type, 'html'); assert.equal(html.t.data.length, 1);
  const side = await scan('Client,Acme,Beta\nExpiry Date,10/10/2027,11/11/2027\nEmail,a@a.com,b@b.com\nService,Antivirus,Antivirus\n', 'side.csv');
  assert.equal(side.t.transposed, true); assert.equal(side.t.data.length, 2);
});

test('legacy .xls and images are refused with guidance', async () => {
  await assert.rejects(parseFile(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3, 4]), 'a.xls'), /Save As/);
  await assert.rejects(parseFile(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]), 'a.png'), /OCR/);
});

test('missing details, smart fill, defaults and service matching', async () => {
  const { t, mapping } = await scan('Client,Product,Renewal Date,Email\nAcme,Microsoft 365,10/10/2027,a@acme.com\nAcme,Microsoft 365,10/11/2028,\nBeta,Antivirus,,b@beta.com\nGamma,Unknown Thing,10/10/2027,g@g.com\n', 'x.csv');
  const off = buildPreview({ data: t.data, mapping, options: {}, ctx: ctx() });
  assert.equal(off.rows[1].rec.client_email, '');                              // nothing is borrowed unless asked
  const r = buildPreview({ data: t.data, mapping, options: { smartFill: true }, ctx: ctx() });
  assert.equal(r.rows[1].rec.client_email, 'a@acme.com');                    // filled from the same client in the file
  assert.ok(r.rows[2].missing.includes('renewal_date'));                       // blank date -> needs details
  assert.equal(r.rows[3].status, 'needs_service');                             // unknown service must be confirmed
  const r2 = buildPreview({ data: t.data, mapping, options: { defaults: { renewal_date: '2027-12-31' }, serviceMap: { unknownthing: '__new__' } }, ctx: ctx() });
  assert.equal(r2.rows[2].status, 'ready'); assert.equal(r2.rows[3].status, 'ready');
  const r3 = buildPreview({ data: t.data, mapping, options: { overrides: { 4: { renewal_date: '2027-01-01' } } }, ctx: ctx() });
  assert.equal(r3.rows[2].rec.renewal_date, '2027-01-01');
});

test('duplicates: in file, against the database, fuzzy names, reference numbers', async () => {
  const { t, mapping } = await scan('Client,Service,Renewal Date,Email,Ref\nAcme Pvt Ltd,Microsoft 365,10/10/2027,a@acme.com,PO-12345\nACME Private Limited,Microsoft 365,12/10/2027,a@acme.com,\nAcme Ltd,Antivirus,01/01/2030,d@d.com,PO-12345\nOrbit,Antivirus,01/01/2027,o@o.com,\n', 'x.csv');
  const existing = [{ id: 7, unique_id: 'RMT-0007', client_name: 'Orbit', service: 'Antivirus', product: '', renewal_date: new Date('2027-01-03'), client_email: 'o@o.com', department_id: 1, reference_id: '' }];
  const r = buildPreview({ data: t.data, mapping, options: {}, ctx: ctx({ existing, scopeDepartmentId: 1 }) });
  assert.equal(r.rows[1].dup.kind, 'file');                 // fuzzy company name, 2 days apart
  assert.equal(r.rows[2].dup.kind, 'file');                 // same PO number
  assert.equal(r.rows[3].dup.kind, 'existing'); assert.equal(r.rows[3].dup.matchUniqueId, 'RMT-0007');
  assert.equal(r.totals.duplicates, 3);
  const other = buildPreview({ data: t.data, mapping, options: {}, ctx: ctx({ existing: [{ ...existing[0], department_id: 9 }], scopeDepartmentId: 1 }) });
  assert.equal(other.rows[3].dup.matchId, null);            // never reveal another department's record
  const nothing = buildPreview({ data: t.data, mapping, options: {}, ctx: ctx({ existing: [{ ...existing[0], renewal_date: new Date('2029-01-01') }] }) });
  assert.equal(nothing.rows[3].dup, null);                  // same client+service but a different year is a new renewal
});

test('intelligence: past dates, outliers, margin, ambiguity and formula injection', async () => {
  const { t, mapping } = await scan('Client,Service,Renewal Date,Email,Value\n=HYPERLINK("x"),Antivirus,01/01/2020,a@a.com,100\nB,Antivirus,05/06/2027,b@b.com,100\nC,Antivirus,06/07/2027,c@c.com,100\nD,Antivirus,07/08/2027,d@d.com,9999999\n', 'x.csv');
  const r = buildPreview({ data: t.data, mapping, options: {}, ctx: ctx() });
  assert.ok(!r.rows[0].rec.client_name.startsWith('='));
  assert.ok(r.rows[0].notes.some(n => /past/.test(n.text)));
  assert.ok(r.rows[3].notes.some(n => /unusually large/.test(n.text)));
  assert.ok(r.insights.some(i => /ambiguous/.test(i.text)));
  assert.equal(r.value.expired, 1);
});

test('smart fill never alters a duplicate that is kept as-is', async () => {
  const { t, mapping } = await scan('Client,Service,Renewal Date,Email,Phone\nAcme,Antivirus,10/10/2027,a@acme.com,9876543210\nAcme,Antivirus,10/10/2027,a@acme.com,\n', 'x.csv');
  const r = buildPreview({ data: t.data, mapping, options: { smartFill: true, defaultDupAction: 'create' }, ctx: ctx() });
  assert.equal(r.rows[1].status, 'duplicate'); assert.equal(r.rows[1].rec.contact_number, '');
});

test('self-learning schema memory matches custom headers at 100% confidence with by: learned', async () => {
  const customHeaders = ['Cust Ref Num', 'Gross Billing Amt', 'Email'];
  const mockData = [
    { rowNumber: 2, cells: ['REF-9921', '₹50,000', 'client@test.com'] },
    { rowNumber: 3, cells: ['REF-9922', '₹75,000', 'client2@test.com'] }
  ];
  const learned = {
    'cust ref num': { field: 'reference_id', usageCount: 3 },
    'gross billing amt': { field: 'value', usageCount: 5 }
  };
  const cols = mapColumns(customHeaders, mockData, [], learned);
  const byHeader = Object.fromEntries(cols.map(c => [c.header, c]));

  assert.equal(byHeader['Cust Ref Num'].field, 'reference_id');
  assert.equal(byHeader['Cust Ref Num'].confidence, 100);
  assert.equal(byHeader['Cust Ref Num'].by, 'learned');

  assert.equal(byHeader['Gross Billing Amt'].field, 'value');
  assert.equal(byHeader['Gross Billing Amt'].confidence, 100);
  assert.equal(byHeader['Gross Billing Amt'].by, 'learned');

  assert.equal(byHeader['Email'].field, 'client_email');
});

