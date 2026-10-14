/**
 * ceoCompare.js — the ONE place the CEO "Quarter Review" numbers are defined.
 * Nothing else (route, email, PDF, drill-down list) computes these figures: they all call buildCompare()/contractsFor().
 *
 * Definitions (also returned to the UI under "How is this calculated?"):
 *  - A contract is DUE in a period when its renewal date falls inside it (soft-deleted contracts are ignored).
 *  - Its outcome is what a person recorded, never something the system guesses from dates:
 *      renewed  = a finished cycle in the renewal_outcomes ledger (written when someone presses Renew), or status Renewed
 *      lost     = status Cancelled OR renewal_confirmation in (lost, cancelled, service_discontinued)
 *      overdue  = the current cycle is not lost and its renewal date is already past (nobody has answered)
 *      open     = the current cycle is not lost and its renewal date is today or later
 *    (A contract with a far-future date is NOT "renewed" just because it is far away: that is only the next cycle.)
 *  - Renewal rate = renewed ÷ due. It is only shown for a CLOSED quarter (every date in it is in the past).
 *    A quarter still running is "in progress" and has no rate.
 *  - Quarters follow the fiscal year (default April start, setting fiscal_year_start_month).
 */
import db from '../db.js';

const DAY = 86400000;
const iso = (d) => d.toISOString().slice(0, 10);
const utc = (y, m, d) => new Date(Date.UTC(y, m, d));
const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const round1 = (v) => Math.round(v * 10) / 10;
const round0 = (v) => Math.round(v);

export const DEFAULT_THRESHOLDS = {
  renewal_rate: { good: 85, watch: 70 },      // % — higher is better
  margin: { good: 20, watch: 10 },            // % — higher is better
  overdue_share: { good: 5, watch: 15 },      // % — lower is better
  top_vendor_share: { good: 35, watch: 50 },  // % — lower is better
  collections: { good: 80, watch: 60 },       // % — higher is better
};

export const LOSS_REASONS = ['Budget / price', 'Moved to a competitor', 'No longer needed', 'No response from client', 'Other', 'No reason recorded'];

// ── Outcome and reason rules ────────────────────────────────────────────────────────────────────────────────
export function outcomeOf(r, today) {
  if (r.__ledger) return 'renewed';                      // a finished cycle from the ledger
  const conf = String(r.renewal_confirmation || '').toLowerCase();
  const status = String(r.status || '').toLowerCase();
  if (status === 'renewed') return 'renewed';
  if (status === 'cancelled' || ['lost', 'cancelled', 'service_discontinued'].includes(conf)) return 'lost';
  return String(r.renewal_date).slice(0, 10) < iso(today) ? 'overdue' : 'open';
}

export function lossReasonOf(r) {
  const fixed = String(r.loss_reason || '').trim();
  if (fixed && LOSS_REASONS.includes(fixed)) return fixed;
  const t = String(r.expiry_reason || '').toLowerCase();
  if (!t.trim()) return 'No reason recorded';
  if (/budget|cost|price|expens|afford|cheap/.test(t)) return 'Budget / price';
  if (/competitor|switch|moved to|alternative|another vendor|replaced/.test(t)) return 'Moved to a competitor';
  if (/not needed|no longer|discontinu|shut|closed down|consolidat|migrat|retire/.test(t)) return 'No longer needed';
  if (/no response|not respond|unreachable|ghost|did not reply/.test(t)) return 'No response from client';
  return 'Other';
}

const hasFollowUp = (r) => { const s = String(r.follow_up_status || '').trim().toLowerCase(); return s !== '' && s !== 'pending' && s !== 'none'; };

// ── Fiscal calendar ─────────────────────────────────────────────────────────────────────────────────────────
export function fiscalQuarterOf(date, startMonth = 4) {
  const y = date.getUTCFullYear(); const m = date.getUTCMonth() + 1;
  const idx = (m - startMonth + 12) % 12;
  return { fy: m >= startMonth ? y : y - 1, q: Math.floor(idx / 3) + 1 };
}
export function quarterRange(fy, q, startMonth = 4) {
  const startIdx = (startMonth - 1) + (q - 1) * 3;
  const from = utc(fy, startIdx, 1);
  const to = utc(fy, startIdx + 3, 0);
  return { from: iso(from), to: iso(to) };
}
export const fyLabel = (fy, startMonth = 4) => (startMonth === 1 ? `FY${fy}` : `FY${fy}-${String((fy + 1) % 100).padStart(2, '0')}`);
export const quarterLabel = (fy, q, startMonth = 4) => `${fyLabel(fy, startMonth)} Q${q}`;
const shiftQuarter = (fy, q, by) => { const n = fy * 4 + (q - 1) + by; return { fy: Math.floor(n / 4), q: (n % 4) + 1 }; };

// ── Aggregation ─────────────────────────────────────────────────────────────────────────────────────────────
export function statsFor(rows, from, to, today) {
  const t = iso(today);
  const s = { from, to, due: 0, renewed: 0, lost: 0, overdue: 0, open: 0, dueValue: 0, renewedValue: 0, lostValue: 0, overdueValue: 0, openValue: 0, invoiced: 0, collected: 0, profit: 0, salesValue: 0 };
  for (const r of rows) {
    const d = String(r.renewal_date).slice(0, 10);
    if (d < from || d > to) continue;
    const o = r.__o || outcomeOf(r, today); const v = num(r.value);
    s.due += 1; s.dueValue += v; s[o] += 1; s[`${o}Value`] += v;
    if (o === 'renewed') {
      s.invoiced += num(r.invoice_value); s.collected += Math.min(num(r.payment_amount), num(r.invoice_value) || num(r.payment_amount));
      s.profit += num(r.profit); s.salesValue += num(r.total_sales_cost) || v;
    }
  }
  s.closed = to < t;
  s.state = to < t ? 'closed' : from > t ? 'upcoming' : 'in_progress';
  s.rate = s.state === 'closed' && s.due > 0 ? round1((s.renewed / s.due) * 100) : null;
  s.cashShare = s.invoiced > 0 ? round1((s.collected / s.invoiced) * 100) : null;
  return s;
}

const MEASURES = {
  rate: { label: 'Renewal rate', unit: '%', pick: (s) => s.rate },
  renewed_value: { label: 'Renewed value', unit: '₹', pick: (s) => (s.state === 'upcoming' ? null : round0(s.renewedValue)) },
  lost_value: { label: 'Lost value', unit: '₹', pick: (s) => (s.state === 'upcoming' ? null : round0(s.lostValue)) },
  due: { label: 'Contracts due', unit: '#', pick: (s) => s.due },
  collected: { label: 'Cash collected', unit: '₹', pick: (s) => (s.state === 'upcoming' ? null : round0(s.collected)) },
};
const SLICES = { department: 'department_name', service: 'service', vendor: 'vendor', owner: 'owner', client: 'client_name' };
export const MEASURE_KEYS = Object.keys(MEASURES);
export const SLICE_KEYS = Object.keys(SLICES);

const pctChange = (cur, prev) => (prev == null || cur == null || prev === 0 ? null : round1(((cur - prev) / Math.abs(prev)) * 100));

// ── Data access ─────────────────────────────────────────────────────────────────────────────────────────────
async function loadRows(tenantId, deptId) {
  const params = [tenantId]; let where = 'r.tenant_id = $1 AND (r.is_deleted IS NULL OR r.is_deleted = FALSE)';
  if (deptId) { params.push(deptId); where += ` AND r.department_id = $${params.length}`; }
  const { rows } = await db.query(
    `SELECT r.id, r.unique_id, r.client_name, r.service, r.vendor, r.owner, r.renewal_date, r.value, r.status, r.renewal_confirmation,
            r.follow_up_status, r.expiry_reason, r.invoice_value, r.payment_amount, r.invoice_sent_date, r.payment_received_date,
            r.profit, r.total_sales_cost, r.department_id, d.name AS department_name, r.updated_at
       FROM marslab_schema.renewals r LEFT JOIN marslab_schema.departments d ON d.id = r.department_id
      WHERE ${where}`, params);

  // Finished cycles (renewed) from the ledger, shaped like contract rows
  const lp = [tenantId]; let lw = 'o.tenant_id = $1';
  if (deptId) { lp.push(deptId); lw += ` AND o.department_id = $${lp.length}`; }
  const { rows: done } = await db.query(
    `SELECT o.id, o.unique_id, o.client_name, o.service, o.vendor, o.owner, o.cycle_date AS renewal_date, o.value, o.profit, o.total_sales_cost, o.invoice_value, o.payment_amount,
            o.invoice_sent_date, o.payment_received_date, o.department_id, d.name AS department_name, o.recorded_at AS updated_at
       FROM marslab_schema.renewal_outcomes o LEFT JOIN marslab_schema.departments d ON d.id = o.department_id
      WHERE ${lw} AND o.outcome = 'renewed'`, lp);
  const ledger = done.map((o) => ({ ...o, id: `o${o.id}`, status: 'Renewed', renewal_confirmation: 'renewed', follow_up_status: 'Completed', expiry_reason: '', __ledger: true }));
  return rows.concat(ledger);
}
export async function loadSettings(tenantId) {
  const { rows } = await db.query(`SELECT key, value FROM marslab_schema.automation_settings WHERE tenant_id = $1 AND key IN ('fiscal_year_start_month','ceo_thresholds','ceo_monthly_email')`, [tenantId]);
  const out = { startMonth: 4, thresholds: JSON.parse(JSON.stringify(DEFAULT_THRESHOLDS)), monthlyEmail: false };
  for (const r of rows) {
    if (r.key === 'fiscal_year_start_month') { const n = parseInt(r.value, 10); if (n >= 1 && n <= 12) out.startMonth = n; }
    if (r.key === 'ceo_thresholds') { try { const j = JSON.parse(r.value); for (const k of Object.keys(DEFAULT_THRESHOLDS)) if (j[k] && Number.isFinite(+j[k].good) && Number.isFinite(+j[k].watch)) out.thresholds[k] = { good: +j[k].good, watch: +j[k].watch }; } catch { /* keep defaults */ } }
    if (r.key === 'ceo_monthly_email') out.monthlyEmail = r.value === 'true';
  }
  return out;
}
export async function saveSettings(tenantId, userId, { thresholds, monthlyEmail, startMonth }) {
  const up = (key, value) => db.query(
    `INSERT INTO marslab_schema.automation_settings (tenant_id, key, value, updated_by, updated_at) VALUES ($1,$2,$3,$4,CURRENT_TIMESTAMP)
     ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP`, [tenantId, key, value, userId]);
  if (thresholds) {
    const clean = {};
    for (const k of Object.keys(DEFAULT_THRESHOLDS)) {
      const g = +thresholds[k]?.good; const w = +thresholds[k]?.watch;
      if (!Number.isFinite(g) || !Number.isFinite(w) || g < 0 || w < 0 || g > 100 || w > 100) throw Object.assign(new Error(`Thresholds for ${k.replace(/_/g, ' ')} must be between 0 and 100.`), { status: 400 });
      const higherBetter = !['overdue_share', 'top_vendor_share'].includes(k);
      if (higherBetter ? w > g : w < g) throw Object.assign(new Error(`For ${k.replace(/_/g, ' ')}, the "watch" line must be ${higherBetter ? 'at or below' : 'at or above'} the "good" line.`), { status: 400 });
      clean[k] = { good: g, watch: w };
    }
    await up('ceo_thresholds', JSON.stringify(clean));
  }
  if (typeof monthlyEmail === 'boolean') await up('ceo_monthly_email', String(monthlyEmail));
  if (startMonth != null) { const n = parseInt(startMonth, 10); if (!(n >= 1 && n <= 12)) throw Object.assign(new Error('The fiscal year start must be a month from 1 to 12.'), { status: 400 }); await up('fiscal_year_start_month', String(n)); }
  return loadSettings(tenantId);
}

// ── Health indicators ───────────────────────────────────────────────────────────────────────────────────────
function indicator(key, label, value, thr, higherBetter, hint) {
  let status = 'nodata';
  if (value != null) status = higherBetter ? (value >= thr.good ? 'good' : value >= thr.watch ? 'watch' : 'risk') : (value <= thr.good ? 'good' : value <= thr.watch ? 'watch' : 'risk');
  return { key, label, value, display: value == null ? '–' : `${value}%`, status, threshold: thr, higherBetter, hint };
}

// ── The report ──────────────────────────────────────────────────────────────────────────────────────────────
export function computeCompare(rowsIn, settings, opts = {}) {
  const today = opts.today || new Date();
  const T = utc(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const sm = settings.startMonth;
  const rows = rowsIn.map((r) => ({ ...r, __o: outcomeOf(r, T) }));
  const cur = fiscalQuarterOf(T, sm);
  const lastClosed = shiftQuarter(cur.fy, cur.q, -1);        // the quarter before the one running now
  let focus = lastClosed;
  if (opts.quarter) { const m = /^(\d{4})-([1-4])$/.exec(opts.quarter); if (m) focus = { fy: +m[1], q: +m[2] }; }
  const mode = ['yoy', 'qoq', 'ytd'].includes(opts.mode) ? opts.mode : 'yoy';
  const measure = MEASURES[opts.measure] ? opts.measure : 'rate';
  const slice = SLICES[opts.slice] ? opts.slice : 'department';
  const M = MEASURES[measure];

  const qStats = (fy, q) => { const { from, to } = quarterRange(fy, q, sm); return { fy, q, label: quarterLabel(fy, q, sm), ...statsFor(rows, from, to, T) }; };
  const F = qStats(focus.fy, focus.q);
  const L = qStats(focus.fy - 1, focus.q);

  // — Tiles
  const lost = rows.filter((r) => r.__o === 'lost' && String(r.renewal_date).slice(0, 10) >= F.from && String(r.renewal_date).slice(0, 10) <= F.to);
  const reasons = {};
  for (const r of lost) { const k = lossReasonOf(r); reasons[k] = reasons[k] || { reason: k, count: 0, value: 0 }; reasons[k].count += 1; reasons[k].value += num(r.value); }
  const reasonList = Object.values(reasons).map((x) => ({ ...x, value: round0(x.value) })).sort((a, b) => b.value - a.value);
  const overdueAll = rows.filter((r) => r.__o === 'overdue');
  const noAnswer = overdueAll.filter((r) => !hasFollowUp(r));
  const horizon = iso(new Date(T.getTime() + 90 * DAY));
  const pipe = rows.filter((r) => r.__o === 'open' && String(r.renewal_date).slice(0, 10) <= horizon);
  const sumV = (a) => round0(a.reduce((s, r) => s + num(r.value), 0));
  const tiles = [
    { key: 'rate', label: `Renewal rate · ${F.label}`, value: F.rate, display: F.rate == null ? 'In progress' : `${F.rate}%`, compare: { label: `${L.label}`, value: L.rate, delta: F.rate != null && L.rate != null ? round1(F.rate - L.rate) : null, unit: 'pts' }, drill: { metric: 'due', from: F.from, to: F.to } },
    { key: 'renewed_value', label: 'Renewed value', value: round0(F.renewedValue), money: true, compare: { label: L.label, value: round0(L.renewedValue), delta: pctChange(F.renewedValue, L.renewedValue), unit: '%' }, drill: { metric: 'renewed', from: F.from, to: F.to } },
    { key: 'lost_value', label: 'Lost value', value: round0(F.lostValue), money: true, note: reasonList[0] ? `Top reason: ${reasonList[0].reason}` : (F.lost ? '' : 'Nothing lost'), compare: { label: L.label, value: round0(L.lostValue), delta: pctChange(F.lostValue, L.lostValue), unit: '%', lowerBetter: true }, drill: { metric: 'lost', from: F.from, to: F.to } },
    { key: 'overdue_no_answer', label: 'Overdue, no follow-up', value: noAnswer.length, display: String(noAnswer.length), money2: sumV(noAnswer), note: `of ${overdueAll.length} overdue`, drill: { metric: 'overdue_no_answer' } },
    { key: 'pipeline', label: 'Next 90 days', value: sumV(pipe), money: true, note: `${pipe.length} contracts due`, drill: { metric: 'pipeline' } },
    { key: 'cash', label: `Cash collected · ${F.label}`, value: F.cashShare, display: F.cashShare == null ? '–' : `${F.cashShare}%`, note: F.invoiced ? `₹${round0(F.collected).toLocaleString('en-IN')} of ₹${round0(F.invoiced).toLocaleString('en-IN')} invoiced` : 'No invoices yet', compare: { label: L.label, value: L.cashShare, delta: F.cashShare != null && L.cashShare != null ? round1(F.cashShare - L.cashShare) : null, unit: 'pts' }, drill: { metric: 'invoiced', from: F.from, to: F.to } },
  ];

  // — Mini trends drawn inside each tile (last 8 quarters; the quarter still running is flagged)
  const q8 = []; for (let i = 7; i >= 0; i--) { const sq = shiftQuarter(focus.fy, focus.q, -i); q8.push(qStats(sq.fy, sq.q)); }
  const series = (pick) => q8.map((x) => ({ label: `Q${x.q}`, value: pick(x), live: x.state !== 'closed' }));
  const byAge = [['0–30 days', 0, 30], ['31–60', 31, 60], ['61–90', 61, 90], ['90+', 91, 99999]].map(([label, lo, hi]) => ({ label, value: overdueAll.filter((r) => { const a = Math.round((T - new Date(String(r.renewal_date).slice(0, 10) + 'T00:00:00Z')) / DAY); return a >= lo && a <= hi; }).length, live: false }));
  const nextMonths = []; for (let i = 0; i < 6; i++) { const a = utc(T.getUTCFullYear(), T.getUTCMonth() + i, 1); const z = utc(T.getUTCFullYear(), T.getUTCMonth() + i + 1, 0); const f = iso(a) < iso(T) ? iso(T) : iso(a); nextMonths.push({ label: a.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' }), value: round0(rows.filter((r) => r.__o === 'open' && String(r.renewal_date).slice(0, 10) >= f && String(r.renewal_date).slice(0, 10) <= iso(z)).reduce((a2, r) => a2 + num(r.value), 0)), live: false }); }
  const trendFor = { rate: series((x) => x.rate), renewed_value: series((x) => (x.state === 'upcoming' ? null : round0(x.renewedValue))), lost_value: series((x) => (x.state === 'upcoming' ? null : round0(x.lostValue))), overdue_no_answer: byAge, pipeline: nextMonths, cash: series((x) => x.cashShare) };
  const trendNote = { rate: 'last 8 quarters', renewed_value: 'last 8 quarters', lost_value: 'last 8 quarters', overdue_no_answer: 'overdue by age', pipeline: 'next 6 months', cash: 'last 8 quarters' };
  for (const t of tiles) { t.trend = trendFor[t.key]; t.trendNote = trendNote[t.key]; t.trendUnit = ['rate', 'cash'].includes(t.key) ? '%' : t.key === 'overdue_no_answer' ? '#' : '₹'; }

  // — Comparison chart
  let chart;
  if (mode === 'yoy') {
    chart = { mode, measure, title: `${M.label}: ${fyLabel(focus.fy, sm)} vs ${fyLabel(focus.fy - 1, sm)}`, series: [1, 2, 3, 4].map((q) => { const a = qStats(focus.fy, q); const b = qStats(focus.fy - 1, q); return { label: `Q${q}`, this: M.pick(a), last: M.pick(b), thisState: a.state, lastState: b.state, from: a.from, to: a.to }; }), thisName: fyLabel(focus.fy, sm), lastName: fyLabel(focus.fy - 1, sm) };
  } else if (mode === 'qoq') {
    const items = []; for (let i = 7; i >= 0; i--) { const sq = shiftQuarter(focus.fy, focus.q, -i); const a = qStats(sq.fy, sq.q); items.push({ label: quarterLabel(sq.fy, sq.q, sm).replace(/^FY/, ''), value: M.pick(a), state: a.state, from: a.from, to: a.to }); }
    chart = { mode, measure, title: `${M.label}: last 8 quarters`, series: items };
  } else {
    const fyStart = quarterRange(focus.fy, 1, sm).from; const lastStart = quarterRange(focus.fy - 1, 1, sm).from;
    const span = Math.round((T - new Date(fyStart + 'T00:00:00Z')) / DAY);
    const thisEnd = iso(T); const lastEnd = iso(new Date(new Date(lastStart + 'T00:00:00Z').getTime() + span * DAY));
    const a = statsFor(rows, fyStart, thisEnd, T); const b = statsFor(rows, lastStart, lastEnd, T);
    const pickYtd = (s) => (measure === 'rate' ? (s.due ? round1((s.renewed / (s.renewed + s.lost + s.overdue || 1)) * 100) : null) : MEASURES[measure].pick({ ...s, state: 'closed' }));
    chart = { mode, measure, title: `${M.label}: year to date vs the same dates last year`, series: [{ label: `${fyLabel(focus.fy, sm)} to ${thisEnd}`, this: pickYtd(a), last: pickYtd(b), from: fyStart, to: thisEnd }], thisName: fyLabel(focus.fy, sm), lastName: fyLabel(focus.fy - 1, sm), note: 'Year-to-date rate = renewed ÷ contracts already decided or overdue.' };
  }

  // — Outcomes (focus quarter)
  const outcomes = { label: F.label, state: F.state, due: F.due, renewed: F.renewed, lost: F.lost, overdue: F.overdue, open: F.open, values: { renewed: round0(F.renewedValue), lost: round0(F.lostValue), overdue: round0(F.overdueValue), open: round0(F.openValue) }, reasons: reasonList, from: F.from, to: F.to };

  // — Breakdown by slice (focus quarter vs last year's quarter)
  const field = SLICES[slice]; const groupKey = (r) => String(r[field] || 'Not set');
  const groups = (qs) => { const m = new Map(); for (const r of rows) { const d = String(r.renewal_date).slice(0, 10); if (d < qs.from || d > qs.to) continue; const k = groupKey(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; };
  const gF = groups(F); const gL = groups(L);
  const sliceVal = (rowsK, qs) => { const s = statsFor(rowsK, qs.from, qs.to, T); return { s, v: measure === 'rate' ? (s.state === 'closed' && s.due >= 3 ? s.rate : null) : MEASURES[measure].pick(s) }; };
  let breakdown = [...gF.entries()].map(([k, rs]) => { const a = sliceVal(rs, F); const b = sliceVal(gL.get(k) || [], L); return { name: k, value: a.v, prev: b.v, change: measure === 'rate' ? (a.v != null && b.v != null ? round1(a.v - b.v) : null) : pctChange(a.v, b.v), changeUnit: measure === 'rate' ? 'pts' : '%', due: a.s.due, renewed: a.s.renewed, lost: a.s.lost, overdue: a.s.overdue, renewedValue: round0(a.s.renewedValue) }; });
  breakdown.sort((x, y) => (y.value ?? -1) - (x.value ?? -1) || y.due - x.due);
  breakdown = breakdown.slice(0, 12).map((b, i) => ({ ...b, rank: b.value == null ? null : i + 1 }));

  // — Risk and cash
  const share = (key, filterFn) => { const m = new Map(); let total = 0; for (const r of rows) { if (!filterFn(r)) continue; const k = String(r[key] || 'Not set'); const v = num(r.value); m.set(k, (m.get(k) || 0) + v); total += v; } const list = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, v]) => ({ name, value: round0(v), share: total ? round1((v / total) * 100) : 0 })); return { total: round0(total), list }; };
  const live = (r) => !r.__ledger && (r.__o === 'open' || r.__o === 'overdue');   // the portfolio as it stands today
  const vendorShare = share('vendor', live); const clientShare = share('client_name', live);
  const ownerMap = new Map(); for (const r of overdueAll) { const k = String(r.owner || 'Not set'); const o = ownerMap.get(k) || { name: k, count: 0, value: 0 }; o.count += 1; o.value += num(r.value); ownerMap.set(k, o); }
  const overdueByOwner = [...ownerMap.values()].sort((a, b) => b.value - a.value).slice(0, 5).map((o) => ({ ...o, value: round0(o.value) }));
  const fyNow = statsFor(rows, quarterRange(cur.fy, 1, sm).from, iso(T), T);
  const collectDays = rows.filter((r) => r.invoice_sent_date && r.payment_received_date).map((r) => (new Date(r.payment_received_date) - new Date(r.invoice_sent_date)) / DAY).filter((d) => d >= 0 && d < 400);
  const risk = { vendorConcentration: vendorShare, clientConcentration: clientShare, overdueByOwner, invoicedVsCollected: { invoiced: round0(fyNow.invoiced), collected: round0(fyNow.collected), share: fyNow.cashShare, period: `${fyLabel(cur.fy, sm)} to date` }, daysToCollect: collectDays.length >= 3 ? round1(collectDays.reduce((a, b) => a + b, 0) / collectDays.length) : null, daysToCollectSample: collectDays.length };

  // — Forecast: next 90 days of open contracts × the renewal rate of recent closed quarters
  const used = []; for (let i = 0; i < 8 && used.length < 4; i++) { const sq = shiftQuarter(lastClosed.fy, lastClosed.q, -i); const s = qStats(sq.fy, sq.q); if (s.state === 'closed' && s.due >= 5) used.push({ label: s.label, rate: s.rate }); }
  let forecast;
  if (used.length < 2) forecast = { available: false, reason: 'Not enough closed quarters yet (need at least 2 quarters with 5 or more contracts due).' };
  else {
    const rates = used.map((u) => u.rate); const lo = Math.min(...rates); const hi = Math.max(...rates); const avg = rates.reduce((a, b) => a + b, 0) / rates.length; const spread = hi - lo; const base = sumV(pipe);
    forecast = { available: true, horizonDays: 90, openValue: base, openCount: pipe.length, expected: round0(base * avg / 100), low: round0(base * lo / 100), high: round0(base * hi / 100), rate: round1(avg), confidence: used.length >= 4 && spread <= 10 ? 'high' : used.length >= 3 || spread <= 20 ? 'medium' : 'low', quartersUsed: used };
  }

  // — Health indicators (five, labelled, thresholds editable)
  const th = settings.thresholds;
  const decided = rows.filter((r) => r.__o !== 'open' && String(r.renewal_date).slice(0, 10) <= iso(T));
  const overdueShare = decided.length ? round1((overdueAll.length / decided.length) * 100) : null;
  const margin = F.salesValue > 0 ? round1((F.profit / F.salesValue) * 100) : null;
  const topVendor = vendorShare.list[0] ? vendorShare.list[0].share : null;
  const health = [
    indicator('renewal_rate', 'Renewal rate', F.rate, th.renewal_rate, true, `${F.label}`),
    indicator('margin', 'Margin', margin, th.margin, true, `Renewed contracts, ${F.label}`),
    indicator('overdue_share', 'Overdue share', overdueShare, th.overdue_share, false, 'Overdue ÷ contracts already due'),
    indicator('top_vendor_share', 'Top-vendor share', topVendor, th.top_vendor_share, false, vendorShare.list[0] ? vendorShare.list[0].name : ''),
    indicator('collections', 'Collections', F.cashShare, th.collections, true, `Cash collected, ${F.label}`),
  ];

  // — What changed: short rule-based sentences, each tied to a number that can be opened
  const inr = (n) => `₹${round0(n).toLocaleString('en-IN')}`;
  const changed = [];
  if (F.rate != null && L.rate != null) { const d = round1(F.rate - L.rate); if (Math.abs(d) >= 2) changed.push({ text: `The renewal rate for ${F.label} was ${F.rate}%, ${d > 0 ? 'up' : 'down'} ${Math.abs(d)} points from ${L.rate}% in ${L.label}.`, tone: d > 0 ? 'good' : 'bad', metric: 'rate' }); else changed.push({ text: `The renewal rate for ${F.label} held steady at ${F.rate}% (${L.label}: ${L.rate}%).`, tone: 'neutral', metric: 'rate' }); }
  else if (F.rate != null) changed.push({ text: `The renewal rate for ${F.label} was ${F.rate}%. There is no ${L.label} data to compare with.`, tone: 'neutral', metric: 'rate' });
  const rv = pctChange(F.renewedValue, L.renewedValue); if (rv != null && Math.abs(rv) >= 5) changed.push({ text: `Renewed value was ${inr(F.renewedValue)}, ${rv > 0 ? 'up' : 'down'} ${Math.abs(rv)}% on ${L.label}.`, tone: rv > 0 ? 'good' : 'bad', metric: 'renewed_value' });
  if (F.lost > 0 && reasonList[0]) changed.push({ text: `${F.lost} contract${F.lost > 1 ? 's' : ''} worth ${inr(F.lostValue)} ${F.lost > 1 ? 'were' : 'was'} lost; the largest share was "${reasonList[0].reason}" (${inr(reasonList[0].value)}).`, tone: 'bad', metric: 'lost_value' });
  if (noAnswer.length > 0) changed.push({ text: `${noAnswer.length} overdue contract${noAnswer.length > 1 ? 's' : ''} worth ${inr(sumV(noAnswer))} ${noAnswer.length > 1 ? 'have' : 'has'} no recorded follow-up.`, tone: 'bad', metric: 'overdue_no_answer' });
  const movers = breakdown.filter((b) => slice === 'department' && b.change != null && measure === 'rate'); if (movers.length >= 2) { const w = [...movers].sort((a, b) => a.change - b.change)[0]; if (w.change <= -3) changed.push({ text: `${w.name} fell ${Math.abs(w.change)} points to ${w.value}%, the biggest drop.`, tone: 'bad', metric: 'rate' }); }
  if (topVendor != null && topVendor > th.top_vendor_share.watch) changed.push({ text: `${vendorShare.list[0].name} accounts for ${topVendor}% of contract value, above your ${th.top_vendor_share.watch}% limit.`, tone: 'bad', metric: 'vendor' });
  if (forecast.available) changed.push({ text: `${pipe.length} contracts worth ${inr(forecast.openValue)} fall due in the next 90 days; at the recent rate you can expect about ${inr(forecast.expected)} (${inr(forecast.low)} to ${inr(forecast.high)}).`, tone: 'neutral', metric: 'pipeline' });
  if (changed.length === 0) changed.push({ text: 'Nothing has moved enough to flag. All figures are close to last year.', tone: 'neutral', metric: 'rate' });

  // — Data quality
  const recent = rows.filter((r) => String(r.renewal_date).slice(0, 10) >= quarterRange(shiftQuarter(cur.fy, cur.q, -8).fy, shiftQuarter(cur.fy, cur.q, -8).q, sm).from);
  const stale = recent.filter((r) => r.__o === 'overdue' && (T - new Date(String(r.renewal_date).slice(0, 10) + 'T00:00:00Z')) / DAY > 60);
  const checks = [
    { key: 'no_value', label: 'contracts without a value', count: recent.filter((r) => !num(r.value)).length },
    { key: 'no_vendor', label: 'contracts without a vendor', count: recent.filter((r) => !String(r.vendor || '').trim()).length },
    { key: 'no_owner', label: 'contracts without an owner', count: recent.filter((r) => !String(r.owner || '').trim()).length },
    { key: 'stale_overdue', label: 'contracts overdue for more than 60 days with no outcome', count: stale.length },
    { key: 'lost_no_reason', label: 'lost contracts without a reason', count: recent.filter((r) => r.__o === 'lost' && lossReasonOf(r) === 'No reason recorded').length },
  ].filter((c) => c.count > 0);
  const issues = checks.reduce((s, c) => s + c.count, 0);
  const quality = { total: recent.length, checks, level: recent.length === 0 ? 'nodata' : issues / Math.max(1, recent.length) > 0.1 ? 'warn' : issues > 0 ? 'note' : 'clean', lastUpdated: rows.reduce((m, r) => (r.updated_at && new Date(r.updated_at) > m ? new Date(r.updated_at) : m), new Date(0)) };
  if (quality.lastUpdated.getTime() === 0) quality.lastUpdated = null;

  const history = quarterRange(shiftQuarter(cur.fy, cur.q, -8).fy, shiftQuarter(cur.fy, cur.q, -8).q, sm);
  return {
    meta: { today: iso(T), mode, measure, measureLabel: M.label, measureUnit: M.unit, slice, focus: { fy: focus.fy, q: focus.q, key: `${focus.fy}-${focus.q}`, label: F.label, from: F.from, to: F.to, state: F.state }, current: { label: quarterLabel(cur.fy, cur.q, sm) }, fiscalStartMonth: sm, hasHistory: rows.some((r) => String(r.renewal_date).slice(0, 10) < history.to), totalContracts: rows.length },
    tiles, chart, outcomes, breakdown, risk, forecast, changed: changed.slice(0, 6), health, quality,
    definitions: [
      'A contract is "due" in a period when its renewal date falls inside it. Deleted contracts are ignored.',
      'Renewed means someone pressed Renew: each finished cycle is kept in a permanent record, so it still counts in the quarter it was due. Lost is marked by your team. A contract that is not lost and is past its date with no answer is "overdue"; otherwise it is "open". Nothing is guessed from dates.',
      'Renewal rate = renewed ÷ due, shown only for a closed quarter. A quarter still running is "in progress" and has no rate, so it can never look like 0% or 100%.',
      'Quarters follow your fiscal year (set in Compare settings, April by default).',
      'Cash collected = payments received ÷ invoiced value, on renewed cycles.',
      'The forecast multiplies the value falling due in the next 90 days by the renewal rate of up to four recent closed quarters (low = worst, high = best). With fewer than two usable quarters it says "not enough data".',
      'Loss reasons come from the reason recorded on the lost contract, grouped into fixed categories.',
    ],
    _rows: rows, _T: T,
  };
}

export async function buildCompare(tenantId, opts = {}) {
  const [settings, rows] = await Promise.all([loadSettings(tenantId), loadRows(tenantId, opts.dept ? parseInt(opts.dept, 10) : null)]);
  const out = computeCompare(rows, settings, opts);
  delete out._rows; delete out._T;
  out.settings = { thresholds: settings.thresholds, monthlyEmail: settings.monthlyEmail, fiscalStartMonth: settings.startMonth };
  return out;
}

// ── Contracts behind a number ───────────────────────────────────────────────────────────────────────────────
export function selectContracts(rowsIn, q, todayIn) {
  const T = todayIn || new Date(); const today = utc(T.getUTCFullYear(), T.getUTCMonth(), T.getUTCDate());
  const from = q.from || '0000-01-01'; const to = q.to || '9999-12-31';
  const horizon = iso(new Date(today.getTime() + 90 * DAY));
  const field = SLICES[q.slice]; const sliceOk = (r) => !field || !q.sliceValue || String(r[field] || 'Not set') === q.sliceValue;
  const metric = q.metric;
  const sel = rowsIn.map((r) => ({ ...r, __o: outcomeOf(r, today) })).filter((r) => {
    const d = String(r.renewal_date).slice(0, 10); const inRange = d >= from && d <= to;
    if (!sliceOk(r)) return false;
    switch (metric) {
      case 'due': return inRange;
      case 'renewed': case 'lost': case 'overdue': case 'open': return inRange && r.__o === metric;
      case 'overdue_no_answer': return r.__o === 'overdue' && !hasFollowUp(r);
      case 'overdue_all': return r.__o === 'overdue';
      case 'pipeline': return r.__o === 'open' && d <= horizon;
      case 'invoiced': return inRange && r.__o === 'renewed' && num(r.invoice_value) > 0;
      case 'collected': return inRange && r.__o === 'renewed' && num(r.payment_amount) > 0;
      case 'vendor': return String(r.vendor || 'Not set') === q.sliceValue && !r.__ledger && ['open', 'overdue'].includes(r.__o);
      default: return false;
    }
  }).sort((a, b) => String(a.renewal_date).localeCompare(String(b.renewal_date)));
  return sel.slice(0, 2000).map((r) => ({ id: r.id, rmtId: r.unique_id, client: r.client_name, service: r.service, vendor: r.vendor, owner: r.owner, department: r.department_name, renewalDate: String(r.renewal_date).slice(0, 10), value: num(r.value), outcome: r.__o, followUp: r.follow_up_status || '', invoiced: num(r.invoice_value), paid: num(r.payment_amount), lossReason: r.__o === 'lost' ? lossReasonOf(r) : '' }));
}

export async function contractsFor(tenantId, q) {
  const rows = await loadRows(tenantId, q.dept ? parseInt(q.dept, 10) : null);
  return selectContracts(rows, q, q.today ? new Date(q.today) : new Date());
}

// ── Email: monthly CEO brief (same numbers as the page) ─────────────────────────────────────────────────────
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
export function briefHtml(rep, company = '') {
  const inr = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`;
  const tile = (t) => `<td style="padding:10px 14px;border:1px solid #e6dfee;border-radius:10px;vertical-align:top"><div style="font-size:11px;color:#6b6280;text-transform:uppercase">${esc(t.label)}</div><div style="font-size:20px;font-weight:700;color:#1d1230">${t.money ? inr(t.value) : esc(t.display ?? t.value)}</div>${t.note ? `<div style="font-size:11px;color:#6b6280">${esc(t.note)}</div>` : ''}</td>`;
  const dot = { good: '#0f766e', watch: '#b45309', risk: '#be123c', nodata: '#9ca3af' };
  return `<div style="font-family:Arial,sans-serif;max-width:640px;margin:auto;color:#1d1230">
    <h2 style="color:#7a2a86;margin-bottom:2px">Quarter review: ${esc(rep.meta.focus.label)}</h2><p style="color:#6b6280;margin-top:0">${esc(company)} · prepared ${esc(rep.meta.today)}</p>
    <table cellspacing="8" style="width:100%"><tr>${rep.tiles.slice(0, 3).map(tile).join('')}</tr><tr>${rep.tiles.slice(3, 6).map(tile).join('')}</tr></table>
    <h3>What changed</h3><ul>${rep.changed.map((c) => `<li style="margin-bottom:6px">${esc(c.text)}</li>`).join('')}</ul>
    <h3>Health</h3><p>${rep.health.map((h) => `<span style="display:inline-block;margin:2px 8px 2px 0"><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${dot[h.status]}"></span> ${esc(h.label)} <b>${esc(h.display)}</b></span>`).join('')}</p>
    <p style="color:#6b6280;font-size:12px">Open the Quarter Review in RMT for the contracts behind every number.</p></div>`;
}

export async function sendMonthlyBriefs(now = new Date()) {
  const { sendEmail } = await import('./emailService.js');
  const { rows: tenants } = await db.query(`SELECT t.id, t.company_name FROM marslab_schema.tenants t JOIN marslab_schema.automation_settings s ON s.tenant_id = t.id AND s.key = 'ceo_monthly_email' AND s.value = 'true' WHERE t.status IN ('active','trial','trialing')`);
  const month = now.toISOString().slice(0, 7); let sent = 0;
  for (const t of tenants) {
    if (now.getUTCDate() !== 1) continue;
    const { rows: [done] } = await db.query(`SELECT value FROM marslab_schema.automation_settings WHERE tenant_id = $1 AND key = 'ceo_monthly_email_last'`, [t.id]);
    if (done?.value === month) continue;
    const { rows: ceos } = await db.query(`SELECT email, full_name FROM marslab_schema.users WHERE tenant_id = $1 AND role = 'ceo' AND is_active = TRUE`, [t.id]);
    if (!ceos.length) continue;
    const rep = await buildCompare(t.id, {});
    for (const c of ceos) { try { await sendEmail({ to: c.email, subject: `RMT quarter review: ${rep.meta.focus.label}`, html: briefHtml(rep, t.company_name) }); sent += 1; } catch (e) { console.error('[ceo brief]', e.message); } }
    await db.query(`INSERT INTO marslab_schema.automation_settings (tenant_id, key, value, updated_at) VALUES ($1,'ceo_monthly_email_last',$2,CURRENT_TIMESTAMP) ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP`, [t.id, month]);
  }
  return sent;
}
