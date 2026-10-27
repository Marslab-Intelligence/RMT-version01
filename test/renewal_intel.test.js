import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveConfig, INDUSTRIES } from '../server/services/renewalIntel/config.js';
import { computeRisk, tierOf } from '../server/services/renewalIntel/riskEngine.js';
import { detectAnomalies } from '../server/services/renewalIntel/anomalyDetector.js';
import { nextBestAction } from '../server/services/renewalIntel/nextAction.js';
import { calibrateWeights, BASELINE_WEIGHTS } from '../server/services/renewalIntel/trainedModel.js';
import { calculatePricingRecommendation } from '../server/services/renewalIntel/pricingOptimizer.js';

const TODAY = '2026-06-01';
const cfg = resolveConfig(null);
const R = (o = {}) => ({ id: 1, unique_id: 'RMT-1', client_name: 'Acme', service: 'M365', renewal_date: '2026-09-01', value: 100000, renewal_confirmation: 'pending', status: 'Active', invoice_status: 'Not', client_email: 'a@acme.com', contact_number: '9876543210', ...o });
const S = (o = {}) => ({ lastTouchDays: 5, history: { total: 0, bad: 0 }, quote: { count: 0 }, payment: {}, serviceChurn: null, ...o });
const acfg = cfg.anomaly;
const A = (r, o = {}) => detectAnomalies(r, { cfg: acfg, today: TODAY, peers: [], prev: null, quote: null, serviceMedian: 0, serviceCount: 0, ...o });

test('risk: tiers follow the configured thresholds and a healthy renewal scores low', () => {
  assert.equal(tierOf(29, cfg.risk.thresholds), 'low'); assert.equal(tierOf(30, cfg.risk.thresholds), 'medium');
  assert.equal(tierOf(60, cfg.risk.thresholds), 'high'); assert.equal(tierOf(85, cfg.risk.thresholds), 'critical');
  const r = computeRisk(R(), S({ quote: { count: 1, status: 'agreed' } }), cfg, TODAY);
  assert.equal(r.tier, 'low'); assert.ok(r.score < 30);
});

test('risk: the worked example from the spec is explained with the right factors', () => {
  const r = computeRisk(R({ renewal_date: '2026-06-20', invoice_status: 'Sent' }), S({ lastTouchDays: 120, quote: { count: 1, status: 'sent', sentLeadDays: 15 }, payment: { outstanding: true, overdueDays: 45, amount: 50000 }, history: { total: 4, bad: 2, lastBad: true } }), cfg, TODAY);
  assert.ok(['high', 'critical'].includes(r.tier));
  const keys = r.top.map(f => f.key);
  assert.ok(keys.includes('engagement') && keys.includes('payment') && keys.includes('quotation'));
  assert.ok(r.top.length >= 3 && r.top.length <= 5);
  assert.match(r.summary, /120 days since last contact/);
  assert.ok(r.top.every(f => f.why && f.action && f.value));
});

test('risk: expired and imminent unconfirmed renewals are floored; closed ones are not scored', () => {
  assert.ok(computeRisk(R({ renewal_date: '2026-05-01' }), S({ quote: { count: 1, status: 'agreed' } }), cfg, TODAY).score >= 70);
  assert.ok(computeRisk(R({ renewal_date: '2026-06-05' }), S({ quote: { count: 1, status: 'agreed' } }), cfg, TODAY).score >= 50);
  const c = computeRisk(R({ renewal_confirmation: 'renewed' }), S(), cfg, TODAY);
  assert.equal(c.tier, 'closed'); assert.equal(c.score, 0);
});

test('risk: weights and templates are configurable and sanitised', () => {
  const onlyPay = resolveConfig({ industry: 'software', risk: { weights: { engagement: 0, history: 0, quotation: 0, payment: 100, market: 0, time: 0 } } });
  const r = computeRisk(R(), S({ lastTouchDays: 200, payment: { outstanding: true, overdueDays: 10, amount: 1 } }), onlyPay, TODAY);
  assert.equal(r.score, 30);                                                 // only payment counts
  assert.equal(resolveConfig({ industry: 'nope' }).industry, 'software');   // unknown industry falls back
  const bad = resolveConfig({ risk: { thresholds: { medium: 80, high: 50, critical: 10 } } });
  assert.deepEqual(bad.risk.thresholds, { medium: 30, high: 60, critical: 85 });   // nonsense bands are rejected
  assert.equal(resolveConfig({ industry: 'telecom' }).anomaly.marginBaselinePct, INDUSTRIES.telecom.marginBaseline);
});

test('anomalies: each rule fires on the right data and respects its threshold and switch', () => {
  const dup = A(R(), { peers: [R({ id: 2, unique_id: 'RMT-2', renewal_date: '2026-09-10' })] });
  assert.ok(dup.some(a => a.type === 'DUPLICATE'));
  assert.ok(!A(R(), { peers: [R({ id: 2, renewal_date: '2027-09-10' })] }).some(a => a.type === 'DUPLICATE'));
  const vc = A(R({ value: 200000 }), { prev: R({ id: 9, value: 100000, renewal_date: '2025-09-01' }) });
  assert.equal(vc.find(a => a.type === 'VALUE_CHANGE').severity, 'high');
  assert.ok(!A(R({ value: 110000 }), { prev: R({ id: 9, value: 100000, renewal_date: '2025-09-01' }) }).some(a => a.type === 'VALUE_CHANGE'));
  assert.equal(A(R(), { quote: { discountPct: 60, number: 'Q1' } }).find(a => a.type === 'HIGH_DISCOUNT').severity, 'critical');
  assert.ok(!A(R(), { quote: { discountPct: 40, number: 'Q1' } }).some(a => a.type === 'HIGH_DISCOUNT'));
  assert.equal(A(R({ total_sales_cost: 1000, total_purchase_cost: 1200, sales_cost: 1000 })).find(a => a.type === 'LOW_MARGIN').severity, 'critical');
  assert.equal(A(R({ total_sales_cost: 1000, total_purchase_cost: 950, sales_cost: 1000 })).find(a => a.type === 'LOW_MARGIN').severity, 'high');
  assert.ok(!A(R({ total_sales_cost: 1000, total_purchase_cost: 700, sales_cost: 1000 })).some(a => a.type === 'LOW_MARGIN'));
  assert.ok(A(R({ invoice_status: 'Sent', payment_status: 'No', invoice_sent_date: '2026-04-01', invoice_number: 'I1' })).some(a => a.type === 'PAYMENT_OVERDUE'));
  assert.ok(A(R({ invoice_status: 'Sent', payment_status: 'Yes', invoice_value: 1000, payment_amount: 800 })).some(a => a.type === 'PAYMENT_MISMATCH'));
  assert.ok(A(R({ value: 5000000 }), { serviceMedian: 100000, serviceCount: 8 }).some(a => a.type === 'VALUE_OUTLIER'));
  const dq = A(R({ client_email: 'bad', contact_number: '', value: 0 })).find(a => a.type === 'DATA_QUALITY');
  assert.equal(dq.severity, 'medium'); assert.equal(dq.details.issues.length, 3);
  const off = detectAnomalies(R({ client_email: '' }), { cfg: { ...acfg, enabled: { ...acfg.enabled, DATA_QUALITY: false } }, today: TODAY, peers: [] });
  assert.ok(!off.some(a => a.type === 'DATA_QUALITY'));
  assert.ok(!A(R({ renewal_confirmation: 'renewed', client_email: '' })).some(a => a.type === 'DATA_QUALITY'));   // closed renewals are not nagged
});

test('next action: blockers, risk, then progress — with owner, deadline and reason', () => {
  const nba = (r, s, risk, done) => nextBestAction(R(r), S(s), risk || computeRisk(R(r), S(s), cfg, TODAY), TODAY, done);
  const pay = nba({ invoice_status: 'Sent' }, { payment: { outstanding: true, overdueDays: 40, amount: 1 } });
  assert.equal(pay.type, 'collect_payment'); assert.equal(pay.owner_role, 'finance'); assert.equal(pay.due_date, TODAY);
  const lapsed = nba({ renewal_date: '2026-05-01' }, {});
  assert.equal(lapsed.type, 'recover_lapsed'); assert.equal(lapsed.priority, 'critical');
  const appr = nba({ renewal_confirmation: 'awaiting_client_approval', renewal_date: '2026-06-08' }, { quote: { count: 1, status: 'sent' } });
  assert.equal(appr.type, 'follow_up_approval'); assert.equal(appr.due_date, TODAY);
  const urgent = nextBestAction(R(), S(), { score: 88, top: [{ value: 'x' }] }, TODAY);
  assert.equal(urgent.type, 'urgent_call');
  const esc = nextBestAction(R({ renewal_date: '2026-06-20' }), S({ quote: { count: 1, status: 'sent' } }), { score: 65, top: [] }, TODAY);
  assert.equal(esc.type, 'escalate'); assert.equal(esc.owner_role, 'manager'); assert.equal(esc.due_date, '2026-06-02');
  assert.equal(nba({ renewal_date: '2026-07-15' }, {}).type, 'send_quote');                       // 44 days, no quote
  assert.equal(nba({ renewal_date: '2026-12-01' }, { lastTouchDays: null }).type, 'contact_client');
  assert.equal(nba({ renewal_confirmation: 'quote_sent', renewal_date: '2026-08-20' }, { quote: { count: 1, status: 'sent', sentLeadDays: 60 } }).type, 'follow_up_quote');
  assert.equal(nba({ renewal_date: '2026-08-20' }, { quote: { count: 1, status: 'disagreed' } }, { score: 40, top: [] }).type, 'revise_quote');
  const closed = nba({ renewal_confirmation: 'renewed', invoice_status: 'Sent' }, {});
  assert.equal(closed.type, 'none');
  assert.equal(nba({ renewal_confirmation: 'renewed', renewal_date: '2026-06-10' }, {}).type, 'raise_invoice');
});

test('next action: an unreviewed critical anomaly goes to a manager; very old lapses become a win-back decision', () => {
  const a = nextBestAction(R(), S({ criticalAnomaly: '65% discount on quotation Q1' }), computeRisk(R(), S(), cfg, TODAY), TODAY);
  assert.equal(a.type, 'review_anomaly'); assert.equal(a.owner_role, 'manager'); assert.equal(a.priority, 'critical');
  const old = nextBestAction(R({ renewal_date: '2025-01-01' }), S(), computeRisk(R({ renewal_date: '2025-01-01' }), S(), cfg, TODAY), TODAY);
  assert.equal(old.type, 'winback_or_close'); assert.equal(old.priority, 'medium');
});

test('next action: an action finished recently is not recommended again', () => {
  const first = nextBestAction(R({ renewal_date: '2026-07-15' }), S(), computeRisk(R({ renewal_date: '2026-07-15' }), S(), cfg, TODAY), TODAY);
  assert.equal(first.type, 'send_quote');
  const next = nextBestAction(R({ renewal_date: '2026-07-15' }), S(), computeRisk(R({ renewal_date: '2026-07-15' }), S(), cfg, TODAY), TODAY, new Set(['send_quote']));
  assert.notEqual(next.type, 'send_quote');
});

test('trained model: calibrates empirical weights from historical outcomes', () => {
  const mockHistory = [
    { id: 1, isChurned: 1, touchCount: 0, quoteDisagreed: 1 },
    { id: 2, isChurned: 1, touchCount: 0, quoteDisagreed: 0 },
    { id: 3, isChurned: 1, touchCount: 0, quoteDisagreed: 1 },
    { id: 4, isChurned: 0, touchCount: 4, quoteDisagreed: 0 },
    { id: 5, isChurned: 0, touchCount: 3, quoteDisagreed: 0 },
    { id: 6, isChurned: 0, touchCount: 5, quoteDisagreed: 0 },
    { id: 7, isChurned: 0, touchCount: 2, quoteDisagreed: 0 },
    { id: 8, isChurned: 0, touchCount: 1, quoteDisagreed: 0 },
    { id: 9, isChurned: 1, touchCount: 0, quoteDisagreed: 1 },
    { id: 10, isChurned: 0, touchCount: 6, quoteDisagreed: 0 },
  ];
  const { weights, metrics } = calibrateWeights(mockHistory);
  assert.equal(metrics.sampleSize, 10);
  assert.equal(metrics.churnCount, 4);
  assert.equal(metrics.retainedCount, 6);
  assert.equal(metrics.modelType, 'empirical_bayesian');
  // Zero-touch accounts heavily churned, so engagement weight should increase
  assert.ok(weights.engagement >= BASELINE_WEIGHTS.engagement);
  // Ensure weights sum to 100
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  assert.equal(total, 100);
});

test('pricing optimizer: calculates growth expansion, inflation CPI, and margin defense', () => {
  // Low-risk account -> Growth Expansion (+6.5% to +8.5%)
  const lowRisk = calculatePricingRecommendation(R({ value: 100000, total_purchase_cost: 60000 }), { score: 18, tier: 'low' }, { history: { total: 3, bad: 0 } });
  assert.equal(lowRisk.strategy, 'growth_expansion');
  assert.ok(lowRisk.upliftPct >= 6.5);
  assert.ok(lowRisk.recommendedValue > 100000);
  assert.ok(lowRisk.projectedMarginPct >= 20);

  // Medium-risk account -> Standard CPI (+4.5%)
  const medRisk = calculatePricingRecommendation(R({ value: 50000 }), { score: 45, tier: 'medium' }, {});
  assert.equal(medRisk.strategy, 'standard_cpi');
  assert.equal(medRisk.upliftPct, 4.5);
  assert.equal(medRisk.recommendedValue, 52250);

  // High-risk account -> Price Freeze (0%)
  const highRisk = calculatePricingRecommendation(R({ value: 80000 }), { score: 68, tier: 'high' }, { payment: { outstanding: true } });
  assert.equal(highRisk.strategy, 'retention_freeze');
  assert.equal(highRisk.upliftPct, 0);
  assert.equal(highRisk.recommendedValue, 80000);

  // Disagreed Quote + Healthy Margin -> Margin Defensive Concession (-5%)
  const quoteRejected = calculatePricingRecommendation(R({ value: 100000, total_purchase_cost: 50000 }), { score: 85, tier: 'critical' }, { quote: { status: 'disagreed' } });
  assert.equal(quoteRejected.strategy, 'margin_defensive');
  assert.equal(quoteRejected.upliftPct, -5.0);
  assert.equal(quoteRejected.recommendedValue, 95000);
});

