import test from 'node:test';
import assert from 'node:assert/strict';
import { fiscalQuarterOf, quarterRange, quarterLabel, outcomeOf, lossReasonOf, statsFor, computeCompare, selectContracts, DEFAULT_THRESHOLDS } from '../server/services/ceoCompare.js';

const TODAY = new Date(Date.UTC(2026, 9, 8)); // 8 Oct 2026 → FY2026-27 Q3 is running, Q2 is the last closed quarter
const settings = { startMonth: 4, thresholds: JSON.parse(JSON.stringify(DEFAULT_THRESHOLDS)), monthlyEmail: false };
let n = 0;
const row = (date, o = {}) => ({ id: ++n, unique_id: `T-${n}`, client_name: o.client || `Client ${n}`, service: o.service || 'Svc', vendor: o.vendor ?? 'V1', owner: o.owner ?? 'Asha', renewal_date: date, value: o.value ?? 1000, status: o.status || 'Pending Renewal', renewal_confirmation: o.conf || 'pending', follow_up_status: o.follow || '', expiry_reason: o.reason || '', invoice_value: o.inv || 0, payment_amount: o.paid || 0, profit: o.profit || 0, total_sales_cost: o.sales || 0, department_id: 1, department_name: o.dept || 'Cloud', updated_at: '2026-10-01T00:00:00Z' });
const renewed = (d, o = {}) => ({ ...row(d, { ...o, conf: 'renewed', status: 'Renewed' }), __ledger: true });   // a finished cycle from the ledger
const lost = (d, o = {}) => row(d, { ...o, conf: 'lost', status: 'Expired' });

test('fiscal quarters follow an April year', () => {
  assert.deepEqual(fiscalQuarterOf(new Date(Date.UTC(2026, 3, 1))), { fy: 2026, q: 1 });
  assert.deepEqual(fiscalQuarterOf(new Date(Date.UTC(2026, 2, 31))), { fy: 2025, q: 4 });
  assert.deepEqual(fiscalQuarterOf(TODAY), { fy: 2026, q: 3 });
  assert.deepEqual(quarterRange(2026, 3), { from: '2026-10-01', to: '2026-12-31' });
  assert.equal(quarterLabel(2026, 2), 'FY2026-27 Q2');
  assert.deepEqual(quarterRange(2025, 4), { from: '2026-01-01', to: '2026-03-31' });
  assert.deepEqual(fiscalQuarterOf(new Date(Date.UTC(2026, 0, 15)), 1), { fy: 2026, q: 1 });
});

test('outcome is decided by people, and dates only split open from overdue', () => {
  assert.equal(outcomeOf(renewed('2026-08-01'), TODAY), 'renewed');
  // a far-future date is just the next cycle: never counted as renewed
  assert.equal(outcomeOf(row('2027-02-01', { status: 'Active', conf: 'renewed' }), TODAY), 'open');
  assert.equal(outcomeOf(row('2026-08-01', { status: 'Expired', conf: 'renewed' }), TODAY), 'overdue');
  assert.equal(outcomeOf(lost('2026-08-01'), TODAY), 'lost');
  assert.equal(outcomeOf(row('2026-08-01'), TODAY), 'overdue');
  assert.equal(outcomeOf(row('2026-10-08'), TODAY), 'open');
  assert.equal(outcomeOf(row('2026-12-01', { status: 'Cancelled' }), TODAY), 'lost');
  assert.equal(outcomeOf(row('2026-08-01', { conf: 'service_discontinued' }), TODAY), 'lost');
});

test('rate = renewed / due, only for a closed quarter; running quarter has no rate', () => {
  const rows = [...Array(7)].map(() => renewed('2026-08-10')).concat([...Array(2)].map(() => lost('2026-08-15')), [row('2026-09-20')]);
  const closed = statsFor(rows, '2026-07-01', '2026-09-30', TODAY);
  assert.equal(closed.due, 10); assert.equal(closed.rate, 70); assert.equal(closed.state, 'closed'); assert.equal(closed.overdue, 1);
  const running = statsFor([renewed('2026-10-02'), row('2026-11-01')], '2026-10-01', '2026-12-31', TODAY);
  assert.equal(running.state, 'in_progress'); assert.equal(running.rate, null);
  const future = statsFor([row('2027-02-01')], '2027-01-01', '2027-03-31', TODAY);
  assert.equal(future.state, 'upcoming'); assert.equal(future.rate, null);
});

function history() {
  const rows = [];
  const add = (from, due, ren, lostN, extra = {}) => { for (let i = 0; i < due; i++) { const d = new Date(from.getTime() + i * 86400000 * 3); const ds = d.toISOString().slice(0, 10); rows.push(i < ren ? renewed(ds, { value: 10000, inv: 10000, paid: i % 2 ? 10000 : 5000, profit: 2500, sales: 10000, ...extra }) : i < ren + lostN ? lost(ds, { value: 10000, reason: i % 2 ? 'Budget cut' : 'Moved to a competitor', ...extra }) : row(ds, { value: 10000, ...extra })); } };
  add(new Date(Date.UTC(2025, 6, 1)), 20, 15, 4);   // FY25-26 Q2: 15/20 = 75%
  add(new Date(Date.UTC(2025, 9, 1)), 20, 16, 3);   // Q3: 80%
  add(new Date(Date.UTC(2026, 0, 1)), 20, 14, 5);   // Q4: 70%
  add(new Date(Date.UTC(2026, 3, 1)), 20, 17, 2);   // FY26-27 Q1: 85%
  add(new Date(Date.UTC(2026, 6, 1)), 20, 18, 1);   // Q2 (focus): 90%
  return rows;
}

test('year-on-year comparison, tiles and explanations agree with each other', () => {
  const rows = history();
  const rep = computeCompare(rows, settings, { today: TODAY, mode: 'yoy', measure: 'rate' });
  assert.equal(rep.meta.focus.label, 'FY2026-27 Q2');
  assert.equal(rep.tiles[0].value, 90); assert.equal(rep.tiles[0].compare.value, 75); assert.equal(rep.tiles[0].compare.delta, 15);
  const q2 = rep.chart.series[1]; assert.equal(q2.this, 90); assert.equal(q2.last, 75);
  assert.equal(rep.chart.series[2].thisState, 'in_progress'); assert.equal(rep.chart.series[2].this, null);   // Q3 running: no rate
  assert.equal(rep.chart.series[3].thisState, 'upcoming');
  assert.match(rep.changed[0].text, /up 15 points/);
  assert.equal(rep.outcomes.due, 20); assert.equal(rep.outcomes.renewed + rep.outcomes.lost + rep.outcomes.overdue + rep.outcomes.open, 20);
  // every headline number opens a list with exactly that many contracts
  const list = (metric, q) => selectContracts(rows, { metric, ...q }, TODAY).length;
  assert.equal(list('renewed', { from: rep.outcomes.from, to: rep.outcomes.to }), rep.outcomes.renewed);
  assert.equal(list('lost', { from: rep.outcomes.from, to: rep.outcomes.to }), rep.outcomes.lost);
  assert.equal(list('due', { from: rep.outcomes.from, to: rep.outcomes.to }), rep.outcomes.due);
  assert.equal(list('overdue_no_answer', {}), rep.tiles[3].value);
});

test('forecast needs enough closed quarters, and reports its range and quarters used', () => {
  const few = computeCompare([...Array(6)].map(() => renewed('2026-08-10')), settings, { today: TODAY });
  assert.equal(few.forecast.available, false); assert.match(few.forecast.reason, /Not enough/);
  const rep = computeCompare(history().concat([row('2026-11-10', { value: 10000 }), row('2026-12-10', { value: 10000 })]), settings, { today: TODAY });
  assert.equal(rep.forecast.available, true);
  assert.ok(rep.forecast.low <= rep.forecast.expected && rep.forecast.expected <= rep.forecast.high);
  assert.ok(rep.forecast.quartersUsed.length >= 3); assert.ok(['low', 'medium', 'high'].includes(rep.forecast.confidence));
});

test('breakdown ranks by the chosen measure and shows change against last year', () => {
  const rows = [];
  for (let i = 0; i < 10; i++) { rows.push(renewed('2026-08-05', { dept: 'Cloud' })); rows.push(i < 5 ? renewed('2026-08-06', { dept: 'Security' }) : lost('2026-08-06', { dept: 'Security' })); }
  for (let i = 0; i < 10; i++) { rows.push(i < 6 ? renewed('2025-08-05', { dept: 'Cloud' }) : lost('2025-08-05', { dept: 'Cloud' })); }
  const rep = computeCompare(rows, settings, { today: TODAY, slice: 'department', measure: 'rate' });
  assert.equal(rep.breakdown[0].name, 'Cloud'); assert.equal(rep.breakdown[0].rank, 1); assert.equal(rep.breakdown[0].value, 100); assert.equal(rep.breakdown[0].change, 40);
  assert.equal(rep.breakdown[1].name, 'Security'); assert.equal(rep.breakdown[1].value, 50);
});

test('loss reasons are grouped into fixed categories', () => {
  assert.equal(lossReasonOf({ expiry_reason: 'Budget was cut' }), 'Budget / price');
  assert.equal(lossReasonOf({ expiry_reason: 'Moved to a competitor product' }), 'Moved to a competitor');
  assert.equal(lossReasonOf({ expiry_reason: 'client not responding' }), 'No response from client');
  assert.equal(lossReasonOf({ expiry_reason: '' }), 'No reason recorded');
  assert.equal(lossReasonOf({ loss_reason: 'No longer needed' }), 'No longer needed');
  assert.equal(lossReasonOf({ expiry_reason: 'weather' }), 'Other');
});

test('five health indicators use editable thresholds, in the right direction', () => {
  const rep = computeCompare(history(), settings, { today: TODAY });
  const by = Object.fromEntries(rep.health.map((h) => [h.key, h]));
  assert.equal(rep.health.length, 5);
  assert.equal(by.renewal_rate.status, 'good');
  const strict = computeCompare(history(), { ...settings, thresholds: { ...settings.thresholds, renewal_rate: { good: 95, watch: 92 } } }, { today: TODAY });
  assert.equal(strict.health.find((h) => h.key === 'renewal_rate').status, 'risk');
  const concentrated = computeCompare([row('2026-11-05', { vendor: 'Big', value: 9000 }), row('2026-11-06', { vendor: 'Small', value: 1000 })], settings, { today: TODAY });
  assert.equal(concentrated.health.find((h) => h.key === 'top_vendor_share').status, 'risk');   // 90% > 50% limit, lower is better
});

test('empty and tiny data never invents numbers', () => {
  const rep = computeCompare([], settings, { today: TODAY });
  assert.equal(rep.tiles[0].value, null); assert.equal(rep.forecast.available, false); assert.equal(rep.quality.level, 'nodata');
  assert.equal(rep.meta.hasHistory, false);
  assert.ok(rep.changed.length >= 1);
});

test('data-quality checks flag the gaps that would mislead', () => {
  const rows = history().concat([row('2026-05-01', { value: 0 }), row('2026-06-01', { vendor: '' })]);
  const rep = computeCompare(rows, settings, { today: TODAY });
  const keys = rep.quality.checks.map((c) => c.key);
  assert.ok(keys.includes('no_value')); assert.ok(keys.includes('no_vendor')); assert.ok(keys.includes('stale_overdue'));
});
