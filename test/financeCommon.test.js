import { test } from 'node:test';
import assert from 'node:assert/strict';
import { num, round2, toDateOnly, getPath, extractQuotationNumbers, derivePaymentState, mapQuotationStatus, apportion, renderTemplate, canonicalQuotation } from '../server/services/finance/common.js';

test('num / round2 parse money safely', () => {
  assert.equal(num('₹1,23,456.50'), 123456.5);
  assert.equal(num(null), 0);
  assert.equal(round2(1.005 + 0.0000001), 1.01);
});

test('toDateOnly handles ISO, Xero /Date()/ and junk', () => {
  assert.equal(toDateOnly('2026-10-07T00:00:00.000Z'), '2026-10-07');
  assert.equal(toDateOnly('/Date(1791331200000+0000)/'), new Date(1791331200000).toISOString().slice(0, 10));
  assert.equal(toDateOnly('not a date'), null);
  assert.equal(toDateOnly(null), null);
});

test('getPath reads nested and indexed paths', () => {
  const o = { a: { b: [{ c: 5 }] } };
  assert.equal(getPath(o, 'a.b[0].c'), 5);
  assert.equal(getPath(o, 'a.x.y'), undefined);
});

test('quotation numbers are found anywhere in free text', () => {
  assert.deepEqual(extractQuotationNumbers('Ref qt-2026-0007, also QT-2026-0008-R2 pls'), ['QT-2026-0007', 'QT-2026-0008-R2']);
  assert.deepEqual(extractQuotationNumbers(null, ['PO 4455'], { notes: 'see QT-2027-12345' }), ['QT-2027-12345']);
  assert.deepEqual(extractQuotationNumbers('nothing here'), []);
});

test('payment state is derived from the amounts', () => {
  assert.equal(derivePaymentState({ total: 1000, balance: 0 }), 'paid');
  assert.equal(derivePaymentState({ total: 1000, paid: 400 }), 'partially_paid');
  assert.equal(derivePaymentState({ total: 1000, balance: 600 }), 'partially_paid');
  assert.equal(derivePaymentState({ total: 1000, balance: 1000, dueDate: '2000-01-01' }), 'overdue');
  assert.equal(derivePaymentState({ total: 1000, balance: 1000, dueDate: '2999-01-01' }), 'unpaid');
  assert.equal(derivePaymentState({ total: 1000, balance: 1000, remoteStatus: 'Voided' }), 'void');
  assert.equal(derivePaymentState({ total: 0, balance: 0 }), 'unpaid');
});

test('quotation status words map onto RMT statuses', () => {
  assert.equal(mapQuotationStatus('ACCEPTED'), 'agreed');
  assert.equal(mapQuotationStatus('Declined'), 'disagreed');
  assert.equal(mapQuotationStatus('expired'), 'expired');
  assert.equal(mapQuotationStatus('SENT'), 'sent');
  assert.equal(mapQuotationStatus(undefined), 'sent');
});

test('apportion splits to the cent and always sums to the amount', () => {
  const parts = apportion(1000, [1, 1, 1]);
  assert.equal(round2(parts.reduce((a, b) => a + b, 0)), 1000);
  assert.deepEqual(apportion(100, [3, 1]), [75, 25]);
  assert.equal(round2(apportion(0.05, [1, 1, 1]).reduce((a, b) => a + b, 0)), 0.05);
  assert.deepEqual(apportion(50, [0, 0]), [25, 25]);
});

test('renderTemplate keeps types for whole-value placeholders', () => {
  const out = renderTemplate({ n: '{{quotation_number}}', total: '{{grand_total}}', lines: '{{items}}', memo: 'Quote {{quotation_number}} for {{client_name}}' },
    { quotation_number: 'QT-1', grand_total: 118, items: [{ a: 1 }], client_name: 'Acme' });
  assert.equal(out.n, 'QT-1');
  assert.equal(out.total, 118);
  assert.deepEqual(out.lines, [{ a: 1 }]);
  assert.equal(out.memo, 'Quote QT-1 for Acme');
});

test('canonicalQuotation normalises items and totals', () => {
  const c = canonicalQuotation({ quotation_number: 'QT-2026-0001', client_name: 'Acme', items: [{ service: 'M365', quantity: '2', unitPrice: '500' }], subtotal: '1000', tax_percent: '18', tax_amount: '180', grand_total: '1180', created_at: '2026-10-07T10:00:00Z' });
  assert.equal(c.items[0].description, 'M365');
  assert.equal(c.items[0].quantity, 2);
  assert.equal(c.grandTotal, 1180);
  assert.equal(c.date, '2026-10-07');
});
