import test from 'node:test';
import assert from 'node:assert/strict';
import { marginOf, agingBucket, marginDrops, discrepanciesOf, pct } from '../server/services/renewalIntel/financeIntel.js';

test('margin: uses the sales line, falls back to value, and says when cost is unknown', () => {
  assert.deepEqual(marginOf({ total_sales_cost: 1000, total_purchase_cost: 800, value: 5 }), { revenue: 1000, cost: 800, profit: 200, margin: 20, known: true });
  assert.equal(marginOf({ total_sales_cost: 0, total_purchase_cost: 600, value: 1000 }).margin, 40);
  assert.equal(marginOf({ total_sales_cost: 1000, total_purchase_cost: 0 }).known, false);
  assert.equal(marginOf({ total_sales_cost: 1000, total_purchase_cost: 1300 }).margin, -30);
  assert.equal(pct(1, 0), null);
});

test('receivables ageing buckets', () => {
  assert.deepEqual([0, 30, 31, 60, 61, 90, 91, 400].map(agingBucket), ['0-30', '0-30', '31-60', '31-60', '61-90', '61-90', '90+', '90+']);
});

test('margin drops are flagged against the months before', () => {
  const s = [20, 21, 20, 12, 19].map((m, i) => ({ month: `2026-0${i + 1}`, margin: m }));
  const d = marginDrops(s, 5);
  assert.equal(d.length, 1); assert.equal(d[0].month, '2026-04'); assert.ok(d[0].drop > 7);
  assert.deepEqual(marginDrops([{ month: 'a', margin: 20 }, { month: 'b', margin: 5 }]), []);   // not enough history
});

test('discrepancies between contract, invoice and payment', () => {
  const today = '2026-06-01';
  const t = (r) => discrepanciesOf({ value: 100000, ...r }, today).map(d => d.type);
  assert.deepEqual(t({ invoice_value: 100000 }), []);
  assert.ok(t({ invoice_value: 130000 }).includes('INVOICE_VS_VALUE'));
  assert.ok(!t({ invoice_value: 103000 }).includes('INVOICE_VS_VALUE'));
  assert.ok(t({ invoice_value: 100000, payment_amount: 120000 }).includes('OVERPAID'));
  assert.ok(t({ invoice_value: 100000, payment_amount: 60000, payment_status: 'Yes' }).includes('MARKED_PAID_SHORT'));
  assert.ok(t({ invoice_status: 'Sent', invoice_value: 100000, invoice_sent_date: '2026-03-01' }).includes('UNPAID_INVOICE'));
  assert.ok(!t({ invoice_status: 'Sent', invoice_value: 100000, invoice_sent_date: '2026-05-25' }).includes('UNPAID_INVOICE'));
  assert.ok(t({ renewal_confirmation: 'renewed', renewal_date: '2026-04-01', invoice_status: 'Not' }).includes('RENEWED_NOT_INVOICED'));
});
