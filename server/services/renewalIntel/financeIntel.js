// Financial intelligence: margins, trends, receivables and discrepancies, computed from renewals + the finance ledger.
// Pure helpers are exported for tests; queries live in the route so scope rules stay in one place.
export const pct = (a, b) => (b > 0 ? Math.round(a / b * 1000) / 10 : null);
export const round = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** Revenue base for margin: the sales cost line, else the contract value. */
export function marginOf(r) {
  const revenue = Number(r.total_sales_cost) > 0 ? Number(r.total_sales_cost) : Number(r.value) || 0;
  const cost = Number(r.total_purchase_cost) || 0;
  if (!(revenue > 0) || !(cost > 0)) return { revenue, cost, profit: revenue - cost, margin: null, known: false };
  return { revenue, cost, profit: round(revenue - cost), margin: pct(revenue - cost, revenue), known: true };
}

export const AGING = [['0-30', 0, 30], ['31-60', 31, 60], ['61-90', 61, 90], ['90+', 91, 99999]];
export function agingBucket(days) { return AGING.find(([, lo, hi]) => days >= lo && days <= hi)?.[0] || '0-30'; }

/** Months with a margin drop of more than `dropPts` against the average of the months before them. */
export function marginDrops(series, dropPts = 5) {
  const out = [];
  series.forEach((m, i) => {
    if (m.margin === null || i < 2) return;
    const prior = series.slice(Math.max(0, i - 3), i).filter(x => x.margin !== null);
    if (prior.length < 2) return;
    const avg = prior.reduce((a, x) => a + x.margin, 0) / prior.length;
    if (avg - m.margin > dropPts) out.push({ month: m.month, margin: m.margin, average: Math.round(avg * 10) / 10, drop: Math.round((avg - m.margin) * 10) / 10 });
  });
  return out;
}

/** Contract value vs invoice vs payment checks for one renewal. */
export function discrepanciesOf(r, today = new Date().toISOString().slice(0, 10)) {
  const out = []; const v = Number(r.value) || 0, inv = Number(r.invoice_value) || 0, paid = Number(r.payment_amount) || 0;
  if (inv > 0 && v > 0 && Math.abs(inv - v) / v > 0.05) out.push({ type: 'INVOICE_VS_VALUE', severity: Math.abs(inv - v) / v > 0.2 ? 'high' : 'medium', text: `Invoice ${fmt(inv)} differs from contract value ${fmt(v)} by ${Math.round(Math.abs(inv - v) / v * 100)}%`, difference: round(inv - v) });
  if (inv > 0 && paid > inv + 1) out.push({ type: 'OVERPAID', severity: 'medium', text: `Paid ${fmt(paid)} is more than the invoice ${fmt(inv)}`, difference: round(paid - inv) });
  if (inv > 0 && paid > 0 && paid < inv - 1 && r.payment_status === 'Yes') out.push({ type: 'MARKED_PAID_SHORT', severity: 'high', text: `Marked paid, but only ${fmt(paid)} of ${fmt(inv)} was received`, difference: round(paid - inv) });
  if (r.invoice_status === 'Sent' && !(paid > 0) && r.invoice_sent_date) { const d = Math.round((Date.parse(today) - Date.parse(String(r.invoice_sent_date).slice(0, 10))) / 864e5); if (d > 30) out.push({ type: 'UNPAID_INVOICE', severity: d > 60 ? 'high' : 'medium', text: `Invoice ${r.invoice_number || ''} unpaid for ${d} days`, difference: round(-inv) }); }
  if (r.renewal_confirmation === 'renewed' && r.invoice_status !== 'Sent' && r.renewal_date && Date.parse(String(r.renewal_date).slice(0, 10)) < Date.parse(today) - 14 * 864e5) out.push({ type: 'RENEWED_NOT_INVOICED', severity: 'medium', text: 'Renewed more than two weeks ago but no invoice has been raised', difference: round(-v) });
  return out;
}
const fmt = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
