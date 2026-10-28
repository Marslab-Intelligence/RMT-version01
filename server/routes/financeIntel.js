import { Router } from 'express';
import db from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { buildScopeClause } from '../utils/scope.js';
import { marginOf, pct, round, agingBucket, AGING, marginDrops, discrepanciesOf } from '../services/renewalIntel/financeIntel.js';
import { loadConfig } from '../services/renewalIntel/service.js';

const router = Router();
// Costs and margins are commercially sensitive: admins only (scoped to their department).
const admins = requireRole('super_admin', 'dept_admin');
const wrap = (fn) => async (req, res) => { try { await fn(req, res); } catch (e) { console.error('[finance-intel]', e); res.status(500).json({ error: 'Could not load financial intelligence.' }); } };
const CLOSED_SQL = `r.renewal_confirmation IN ('renewed','lost','cancelled','service_discontinued')`;

async function rows(req, extra = '') {
  const sc = buildScopeClause(req.user, 1, 'r', req.tenant);
  const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? req.query.from : null, to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? req.query.to : null;
  const params = [...sc.params]; let where = `r.is_deleted = false${sc.clause}`;
  if (from) { params.push(from); where += ` AND r.renewal_date >= $${params.length}`; }
  if (to) { params.push(to); where += ` AND r.renewal_date <= $${params.length}`; }
  const { rows } = await db.query(`SELECT r.id, r.unique_id, r.client_name, r.service, r.vendor, r.department_id, r.renewal_date, r.value, r.total_sales_cost, r.total_purchase_cost, r.sales_cost, r.purchase_cost, r.profit, r.renewal_confirmation, r.invoice_status, r.invoice_number, r.invoice_value, r.invoice_sent_date, r.payment_status, r.payment_amount, r.payment_state, r.quotation_number, d.name AS department
      FROM renewals r LEFT JOIN departments d ON d.id = r.department_id WHERE ${where} ${extra}`, params);
  return rows;
}

router.get('/summary', authenticateToken, admins, wrap(async (req, res) => {
  const rs = await rows(req); const today = new Date().toISOString().slice(0, 10);
  let revenue = 0, cost = 0, known = 0, unknown = 0, invoiced = 0, paid = 0;
  const aging = Object.fromEntries(AGING.map(([k]) => [k, { count: 0, amount: 0 }]));
  let recent = 0;
  for (const r of rs) {
    const m = marginOf(r); if (m.known) { revenue += m.revenue; cost += m.cost; known++; } else unknown++;
    const inv = Number(r.invoice_value) || 0, p = Number(r.payment_amount) || 0;
    if (r.invoice_status === 'Sent' && inv > 0) {
      invoiced += inv; paid += Math.min(p, inv);
      const out = inv - Math.min(p, inv);
      if (out > 0.5 && r.invoice_sent_date) { const d = Math.max(0, Math.round((Date.parse(today) - Date.parse(String(r.invoice_sent_date).slice(0, 10))) / 864e5)); const b = aging[agingBucket(d)]; b.count++; b.amount += out; }
      if (r.invoice_sent_date && Date.parse(String(r.invoice_sent_date).slice(0, 10)) > Date.parse(today) - 90 * 864e5) recent += inv;
    }
  }
  const outstanding = round(Object.values(aging).reduce((a, b) => a + b.amount, 0));
  const overdue = round(aging['31-60'].amount + aging['61-90'].amount + aging['90+'].amount);
  const cfg = await loadConfig();
  res.json({
    renewals: rs.length, marginKnown: known, marginUnknown: unknown,
    revenue: round(revenue), cost: round(cost), profit: round(revenue - cost), marginPct: pct(revenue - cost, revenue), baselinePct: cfg.anomaly.marginBaselinePct,
    invoiced: round(invoiced), paid: round(paid), outstanding, overdue, collectionRate: pct(paid, invoiced), dso: recent > 0 ? Math.round(outstanding / recent * 90) : null,
    aging: Object.entries(aging).map(([bucket, v]) => ({ bucket, count: v.count, amount: round(v.amount) })),
  });
}));

const GROUPS = { service: r => r.service || '—', vendor: r => r.vendor || 'No vendor', client: r => r.client_name, department: r => r.department || '—' };
router.get('/margins', authenticateToken, admins, wrap(async (req, res) => {
  const by = GROUPS[req.query.by] ? req.query.by : 'service';
  const rs = await rows(req); const cfg = await loadConfig(); const base = cfg.anomaly.marginBaselinePct, tol = cfg.anomaly.marginTolerancePts;
  const g = new Map();
  for (const r of rs) { const m = marginOf(r); if (!m.known) continue; const k = GROUPS[by](r); const e = g.get(k) || { name: k, renewals: 0, revenue: 0, cost: 0 }; e.renewals++; e.revenue += m.revenue; e.cost += m.cost; g.set(k, e); }
  const list = [...g.values()].map(e => ({ ...e, revenue: round(e.revenue), cost: round(e.cost), profit: round(e.revenue - e.cost), margin: pct(e.revenue - e.cost, e.revenue) })).map(e => ({ ...e, status: e.margin < 0 ? 'loss' : e.margin < base - tol ? 'below' : 'ok' })).sort((a, b) => b.profit - a.profit);
  res.json({ by, baselinePct: base, tolerancePts: tol, rows: list.slice(0, 200), total: list.length });
}));

router.get('/trend', authenticateToken, admins, wrap(async (req, res) => {
  const rs = await rows(req); const m = new Map();
  for (const r of rs) { const mm = marginOf(r); if (!mm.known || !r.renewal_date) continue; const k = String(r.renewal_date).slice(0, 7); const e = m.get(k) || { month: k, revenue: 0, cost: 0, renewals: 0 }; e.revenue += mm.revenue; e.cost += mm.cost; e.renewals++; m.set(k, e); }
  const series = [...m.values()].sort((a, b) => a.month.localeCompare(b.month)).map(e => ({ ...e, revenue: round(e.revenue), cost: round(e.cost), profit: round(e.revenue - e.cost), margin: pct(e.revenue - e.cost, e.revenue) }));
  res.json({ series, drops: marginDrops(series) });
}));

// open renewals whose margin is already bad, or has eroded against the previous renewal of the same client + service
router.get('/at-risk', authenticateToken, admins, wrap(async (req, res) => {
  const rs = await rows(req); const cfg = await loadConfig(); const base = cfg.anomaly.marginBaselinePct - cfg.anomaly.marginTolerancePts;
  const byKey = new Map(); for (const r of rs) { const k = `${String(r.client_name).toLowerCase()}|${String(r.service).toLowerCase()}`; (byKey.get(k) || byKey.set(k, []).get(k)).push(r); }
  const out = [];
  for (const r of rs) {
    if (['renewed', 'lost', 'cancelled', 'service_discontinued'].includes(r.renewal_confirmation)) continue;
    const m = marginOf(r); if (!m.known) continue;
    const reasons = [];
    if (m.margin < 0) reasons.push(`Selling below cost (${m.margin}%)`); else if (m.margin < base) reasons.push(`Margin ${m.margin}% is below the ${base}% floor`);
    const prev = (byKey.get(`${String(r.client_name).toLowerCase()}|${String(r.service).toLowerCase()}`) || []).filter(p => p.id !== r.id && p.renewal_date && r.renewal_date && String(p.renewal_date) < String(r.renewal_date)).sort((a, b) => String(b.renewal_date).localeCompare(String(a.renewal_date)))[0];
    if (prev) { const pm = marginOf(prev); if (pm.known && pm.margin - m.margin > 5) reasons.push(`Margin fell ${Math.round((pm.margin - m.margin) * 10) / 10} pts since ${prev.unique_id} (${pm.margin}% → ${m.margin}%)`); if (pm.known && pm.cost > 0 && m.cost / pm.cost > 1.1 && m.revenue / pm.revenue < 1.03) reasons.push('Vendor cost is up more than 10% but the price was not raised'); }
    if (reasons.length) out.push({ id: r.id, unique_id: r.unique_id, client_name: r.client_name, service: r.service, renewal_date: r.renewal_date, revenue: m.revenue, cost: m.cost, margin: m.margin, reasons });
  }
  out.sort((a, b) => a.margin - b.margin);
  res.json({ floorPct: base, total: out.length, rows: out.slice(0, 200) });
}));

router.get('/discrepancies', authenticateToken, admins, wrap(async (req, res) => {
  const rs = await rows(req); const out = [];
  for (const r of rs) for (const d of discrepanciesOf(r)) out.push({ id: r.id, unique_id: r.unique_id, client_name: r.client_name, service: r.service, ...d });
  const order = { high: 0, medium: 1, low: 2 }; out.sort((a, b) => order[a.severity] - order[b.severity] || Math.abs(b.difference) - Math.abs(a.difference));
  const sc = buildScopeClause(req.user, 1, 'r', req.tenant);
  let unmatched = { count: 0, amount: 0 };
  if (req.user.role === 'super_admin') { const { rows: [u] } = await db.query(`SELECT COUNT(*)::int AS count, COALESCE(SUM(total),0)::float AS amount FROM finance_invoices WHERE quotation_number IS NULL AND status NOT IN ('void','draft')`); unmatched = u; }
  res.json({ total: out.length, rows: out.slice(0, 300), unmatchedInvoices: unmatched });
}));

router.get('/export.csv', authenticateToken, admins, wrap(async (req, res) => {
  const rs = await rows(req); const esc = (v) => { let s = v === null || v === undefined ? '' : String(v); if (/^[=+\-@]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
  const lines = [['ID', 'Client', 'Service', 'Vendor', 'Renewal date', 'Revenue', 'Cost', 'Profit', 'Margin %', 'Invoice', 'Invoice amount', 'Paid'].join(',')];
  for (const r of rs) { const m = marginOf(r); lines.push([r.unique_id, r.client_name, r.service, r.vendor, String(r.renewal_date || '').slice(0, 10), m.revenue, m.cost, m.profit, m.margin ?? '', r.invoice_number, r.invoice_value, r.payment_amount].map(esc).join(',')); }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', 'attachment; filename="financial-intelligence.csv"'); res.send(lines.join('\n'));
}));

export default router;
