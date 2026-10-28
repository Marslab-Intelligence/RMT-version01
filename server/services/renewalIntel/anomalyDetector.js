// Anomaly rules. Pure: each takes a renewal + context and returns zero or more anomalies.
import { normName } from '../smartImport/normalize.js';
import { isClosed, daysBetween } from './riskEngine.js';

const flat = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);
const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const pct = (n) => Math.round(n * 10) / 10;

export const ANOMALY_TYPES = {
  DUPLICATE: 'Possible duplicate renewal', VALUE_CHANGE: 'Unexpected value change', HIGH_DISCOUNT: 'Unusual discount', LOW_MARGIN: 'Margin anomaly',
  PAYMENT_OVERDUE: 'Overdue payment', PAYMENT_MISMATCH: 'Payment does not match invoice', DATA_QUALITY: 'Data quality issue', VALUE_OUTLIER: 'Unusually large value',
};

/**
 * ctx: { cfg (anomaly cfg), today, peers:[renewals same client+service], prev (previous renewal same client+service),
 *        quote:{discountPct, quotation_number}, serviceMedian, serviceCount }
 */
export function detectAnomalies(r, ctx) {
  const c = ctx.cfg, on = c.enabled, out = [];
  const add = (type, severity, title, details, recommendation, fingerprint = '') => { if (on[type] !== false) out.push({ type, severity, title, details, recommendation, fingerprint }); };
  const closed = isClosed(r);
  const rd = iso(r.renewal_date);

  // duplicates: same client + service, dates close together
  const dups = (ctx.peers || []).filter(p => p.id !== r.id && rd && p.renewal_date && Math.abs(daysBetween(rd, iso(p.renewal_date))) <= c.duplicateWindowDays);
  if (dups.length) {
    const ids = [r.id, ...dups.map(d => d.id)].sort((a, b) => a - b);
    add('DUPLICATE', 'high', `Possible duplicate of ${dups.length === 1 ? dups[0].unique_id : `${dups.length} other renewals`}`,
      { matches: dups.slice(0, 5).map(d => ({ id: d.id, unique_id: d.unique_id, renewal_date: iso(d.renewal_date), value: Number(d.value) })), windowDays: c.duplicateWindowDays },
      'Open both records and merge or delete the extra one.', `dup:${ids.join('-')}`);
  }

  // value change vs the previous renewal of the same service
  const prev = ctx.prev;
  if (prev && Number(prev.value) > 0 && Number(r.value) > 0) {
    const change = (Number(r.value) - Number(prev.value)) / Number(prev.value) * 100;
    if (Math.abs(change) > c.valueChangePct) {
      add('VALUE_CHANGE', Math.abs(change) > c.valueChangePct * 2 ? 'high' : 'medium', `Value ${change > 0 ? 'up' : 'down'} ${pct(Math.abs(change))}% on the previous renewal`,
        { previous: Number(prev.value), current: Number(r.value), changePct: pct(change), previousRenewal: prev.unique_id, previousDate: iso(prev.renewal_date) },
        change > 0 ? 'Confirm the increase with the client before the quote goes out.' : 'Check whether a discount or reduced scope was agreed and approved.', `vc:${prev.id}:${Math.round(r.value)}`);
    }
  }

  // discount on the linked quotation
  if (ctx.quote && ctx.quote.discountPct > c.discountPct) {
    add('HIGH_DISCOUNT', 'critical', `${pct(ctx.quote.discountPct)}% discount on quotation ${ctx.quote.number || ''}`.trim(),
      { discountPct: pct(ctx.quote.discountPct), threshold: c.discountPct, quotation: ctx.quote.number },
      'Get a manager to approve this discount before the quotation is honoured.', `disc:${ctx.quote.number || ''}:${Math.round(ctx.quote.discountPct)}`);
  }

  // margin
  const sales = Number(r.total_sales_cost) || 0, cost = Number(r.total_purchase_cost) || 0;
  if (sales > 0 && (cost > 0 || Number(r.sales_cost) > 0)) {
    const margin = (sales - cost) / sales * 100;
    if (margin < 0) add('LOW_MARGIN', 'critical', `Selling below cost (margin ${pct(margin)}%)`, { margin: pct(margin), baseline: c.marginBaselinePct, sales, cost }, 'Finance review required before this renewal proceeds.', 'neg');
    else if (margin < c.marginBaselinePct - c.marginTolerancePts) add('LOW_MARGIN', 'high', `Margin ${pct(margin)}% vs ${c.marginBaselinePct}% baseline`, { margin: pct(margin), baseline: c.marginBaselinePct, tolerance: c.marginTolerancePts, sales, cost }, 'Re-price or negotiate the vendor cost; finance review required.', `m:${Math.round(margin)}`);
  }

  // payments
  const unpaid = r.invoice_status === 'Sent' && r.payment_status !== 'Yes' && !['paid'].includes(r.payment_state);
  if (unpaid && r.invoice_sent_date) {
    const od = daysBetween(ctx.today, iso(r.invoice_sent_date));
    if (od > c.paymentOverdueDays) add('PAYMENT_OVERDUE', od > c.paymentOverdueDays * 2 ? 'high' : 'medium', `Invoice unpaid for ${od} days`, { days: od, invoice: r.invoice_number, amount: Number(r.invoice_value) || null }, 'Collect payment before renewing.', `od:${r.invoice_number || ''}`);
  }
  if (r.payment_amount != null && r.invoice_value != null && Number(r.invoice_value) > 0 && r.payment_status === 'Yes' && Math.abs(Number(r.payment_amount) - Number(r.invoice_value)) > 1) {
    const diff = Number(r.payment_amount) - Number(r.invoice_value);
    add('PAYMENT_MISMATCH', Math.abs(diff) / Number(r.invoice_value) > 0.1 ? 'high' : 'medium', `Paid ${money(r.payment_amount)} against an invoice of ${money(r.invoice_value)}`, { invoice: Number(r.invoice_value), paid: Number(r.payment_amount), difference: diff }, 'Reconcile the payment with finance.', `pm:${Math.round(diff)}`);
  }

  // outlier vs the service
  if (ctx.serviceCount >= 5 && ctx.serviceMedian > 0 && Number(r.value) > ctx.serviceMedian * c.outlierMultiple) {
    add('VALUE_OUTLIER', 'medium', `Value is ${Math.round(Number(r.value) / ctx.serviceMedian)}× the typical ${r.service} renewal`, { value: Number(r.value), median: ctx.serviceMedian, multiple: c.outlierMultiple }, 'Check for an extra zero or a bundled contract.', `ol:${Math.round(r.value)}`);
  }

  // data quality
  if (!closed) {
    const issues = [];
    if (!r.client_email) issues.push('missing client email'); else if (!EMAIL.test(r.client_email)) issues.push('invalid client email');
    if (!r.contact_number) issues.push('missing phone number');
    if (!Number(r.value)) issues.push('contract value is zero');
    if (rd && daysBetween(rd, ctx.today) < -30 && r.status === 'Active') issues.push('past date but still marked Active');
    if (!r.client_name || !r.service) issues.push('missing client or service');
    if (issues.length) add('DATA_QUALITY', issues.some(i => i.includes('email')) ? 'medium' : 'low', `Data quality: ${issues.join(', ')}`, { issues }, 'Complete the missing details so reminders and reports work.', issues.join('|'));
  }
  return out;
}

/** Index helpers used by the batch runner. */
export function buildIndexes(renewals) {
  const byClientService = new Map(), byService = new Map();
  for (const r of renewals) {
    const k = `${normName(r.client_name)}|${flat(r.service)}`;
    (byClientService.get(k) || byClientService.set(k, []).get(k)).push(r);
    (byService.get(flat(r.service)) || byService.set(flat(r.service), []).get(flat(r.service))).push(r);
  }
  const medians = new Map();
  for (const [k, list] of byService) {
    const v = list.map(x => Number(x.value)).filter(x => x > 0).sort((a, b) => a - b);
    medians.set(k, { median: v.length ? v[Math.floor(v.length / 2)] : 0, count: v.length });
  }
  return { byClientService, medians };
}

export function previousOf(r, peers) {
  const rd = iso(r.renewal_date); if (!rd) return null;
  let best = null;
  for (const p of peers) { if (p.id === r.id || !p.renewal_date) continue; const pd = iso(p.renewal_date); if (pd < rd && daysBetween(rd, pd) > 120 && (!best || pd > iso(best.renewal_date))) best = p; }
  return best;
}
