// Defaults + industry templates for the risk, anomaly and action engines. Tenants override any of it.
export const INDUSTRIES = {
  software:   { label: 'Software licensing',     marginBaseline: 20, weights: { engagement: 25, history: 20, quotation: 20, payment: 15, market: 10, time: 10 } },
  equipment:  { label: 'Equipment maintenance',  marginBaseline: 25, weights: { engagement: 20, history: 15, quotation: 15, payment: 20, market: 10, time: 20 } },
  telecom:    { label: 'Telecom / connectivity', marginBaseline: 15, weights: { engagement: 20, history: 25, quotation: 10, payment: 15, market: 20, time: 10 } },
  healthcare: { label: 'Healthcare services',    marginBaseline: 30, weights: { engagement: 20, history: 15, quotation: 15, payment: 15, market: 10, time: 25 } },
  facilities: { label: 'Facilities management',  marginBaseline: 18, weights: { engagement: 25, history: 20, quotation: 15, payment: 20, market: 5, time: 15 } },
};

export const DEFAULT_RISK = {
  weights: INDUSTRIES.software.weights,
  thresholds: { medium: 30, high: 60, critical: 85 },
  params: { noContactDays: 90, lateInvoiceDays: 30, quoteLeadDays: 30, highValue: 100000 },
};

export const DEFAULT_ANOMALY = {
  enabled: { DUPLICATE: true, VALUE_CHANGE: true, HIGH_DISCOUNT: true, LOW_MARGIN: true, PAYMENT_OVERDUE: true, PAYMENT_MISMATCH: true, DATA_QUALITY: true, VALUE_OUTLIER: true },
  valueChangePct: 20,
  discountPct: 50,
  marginBaselinePct: INDUSTRIES.software.marginBaseline,
  marginTolerancePts: 10,
  duplicateWindowDays: 30,
  paymentOverdueDays: 30,
  outlierMultiple: 10,
};

const num = (v, d, lo = 0, hi = 1e9) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

/** Merges stored JSON over the defaults for the tenant's industry, dropping anything invalid. */
export function resolveConfig(row) {
  const industry = INDUSTRIES[row?.industry] ? row.industry : 'software';
  const tpl = INDUSTRIES[industry];
  const r = row?.risk || {}, a = row?.anomaly || {};
  const weights = {};
  for (const k of Object.keys(DEFAULT_RISK.weights)) weights[k] = num(r.weights?.[k], tpl.weights[k], 0, 100);
  if (Object.values(weights).every(w => w === 0)) Object.assign(weights, tpl.weights);
  let t = { medium: num(r.thresholds?.medium, 30, 1, 98), high: num(r.thresholds?.high, 60, 2, 99), critical: num(r.thresholds?.critical, 85, 3, 100) };
  if (!(t.medium < t.high && t.high < t.critical)) t = { ...DEFAULT_RISK.thresholds };
  const p = DEFAULT_RISK.params;
  return {
    industry,
    risk: { weights, thresholds: t, params: { noContactDays: num(r.params?.noContactDays, p.noContactDays, 7, 720), lateInvoiceDays: num(r.params?.lateInvoiceDays, p.lateInvoiceDays, 1, 365), quoteLeadDays: num(r.params?.quoteLeadDays, p.quoteLeadDays, 1, 180), highValue: num(r.params?.highValue, p.highValue) } },
    anomaly: {
      enabled: { ...DEFAULT_ANOMALY.enabled, ...(a.enabled || {}) },
      valueChangePct: num(a.valueChangePct, DEFAULT_ANOMALY.valueChangePct, 1, 1000),
      discountPct: num(a.discountPct, DEFAULT_ANOMALY.discountPct, 1, 100),
      marginBaselinePct: num(a.marginBaselinePct, tpl.marginBaseline, -100, 100),
      marginTolerancePts: num(a.marginTolerancePts, DEFAULT_ANOMALY.marginTolerancePts, 0, 100),
      duplicateWindowDays: num(a.duplicateWindowDays, DEFAULT_ANOMALY.duplicateWindowDays, 1, 365),
      paymentOverdueDays: num(a.paymentOverdueDays, DEFAULT_ANOMALY.paymentOverdueDays, 1, 365),
      outlierMultiple: num(a.outlierMultiple, DEFAULT_ANOMALY.outlierMultiple, 2, 1000),
    },
  };
}
