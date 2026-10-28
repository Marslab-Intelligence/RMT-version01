// Executive summary: exposure, what changed, what is driving risk, what to do first, and how the KPIs stand against targets.
// Everything is derived from stored risk/anomaly/action data and scoped to what the reader may see.
import db from '../../db.js';
import { buildScopeClause } from '../../utils/scope.js';

export const DEFAULT_TARGETS = { renewalRate: 90, margin: 20, collectionRate: 90, overdueShare: 10 };
const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const lakh = (n) => (n >= 1e7 ? `₹${(n / 1e7).toFixed(2)} crore` : n >= 1e5 ? `₹${(n / 1e5).toFixed(1)} lakh` : inr(n));
const OPEN = `r.renewal_confirmation NOT IN ('renewed','lost','cancelled','service_discontinued')`;

export async function loadTargets() {
  const { rows } = await db.query('SELECT features FROM tenant_config LIMIT 1');
  return { ...DEFAULT_TARGETS, ...(rows[0]?.features?.kpiTargets || {}) };
}

export const DRIVER_LABEL = { engagement: 'No recent customer contact', history: 'Past renewals lapsed', quotation: 'Quotation not sent or not accepted', payment: 'Unpaid invoices', market: 'Service-level churn / high value', time: 'Renewal date close or passed' };

export function narrative(s) {
  const lines = [];
  lines.push(`${lakh(s.exposure.open)} of renewals are open across ${s.exposure.openCount} contracts; ${lakh(s.exposure.dueIn30)} falls due in the next 30 days.`);
  if (s.exposure.atRisk > 0) lines.push(`${lakh(s.exposure.atRisk)} (${s.exposure.atRiskPct}%) is at high or critical risk${s.drivers[0] ? `, mainly because of “${s.drivers[0].label.toLowerCase()}”` : ''}.`);
  if (s.exposure.lapsed > 0) lines.push(`${lakh(s.exposure.lapsed)} has already lapsed without a renewal.`);
  const c = s.changes;
  if (c.wins.count || c.losses.count) lines.push(`In the last ${c.days} days ${c.wins.count} renewal${c.wins.count === 1 ? ' was' : 's were'} won (${lakh(c.wins.value)}) and ${c.losses.count} lost (${lakh(c.losses.value)}).`);
  if (c.worsened.length) lines.push(`${c.worsened.length} renewal${c.worsened.length === 1 ? ' has' : 's have'} moved into a higher risk band since last week.`);
  if (s.anomalies.critical) lines.push(`${s.anomalies.critical} critical anomal${s.anomalies.critical === 1 ? 'y needs' : 'ies need'} review.`);
  const miss = s.kpis.filter(k => k.status === 'behind');
  if (miss.length) lines.push(`Behind target: ${miss.map(k => `${k.label} (${k.value}${k.unit} vs ${k.target}${k.unit})`).join(', ')}.`);
  else if (s.kpis.some(k => k.value !== null)) lines.push('All tracked KPIs are on or ahead of target.');
  return lines;
}

export async function buildExecutiveSummary(user, tenant, { days = 30 } = {}) {
  const sc = buildScopeClause(user, 1, 'r', tenant);
  const P = sc.params, S = sc.clause;
  const base = `FROM renewals r LEFT JOIN renewal_risk k ON k.renewal_id = r.id WHERE r.is_deleted = false${S}`;
  const [exp, tiers, drivers, anoms, acts, wl, worse, kp, targets] = await Promise.all([
    db.query(`SELECT COALESCE(SUM(r.value) FILTER (WHERE ${OPEN} AND r.renewal_date >= CURRENT_DATE),0)::float AS open, COUNT(*) FILTER (WHERE ${OPEN} AND r.renewal_date >= CURRENT_DATE)::int AS open_count,
        COALESCE(SUM(r.value) FILTER (WHERE ${OPEN} AND r.renewal_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 30),0)::float AS due30, COALESCE(SUM(r.value) FILTER (WHERE ${OPEN} AND r.renewal_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 60),0)::float AS due60,
        COALESCE(SUM(r.value) FILTER (WHERE ${OPEN} AND r.renewal_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 90),0)::float AS due90,
        COALESCE(SUM(r.value) FILTER (WHERE ${OPEN} AND r.renewal_date < CURRENT_DATE),0)::float AS lapsed, COUNT(*) FILTER (WHERE ${OPEN} AND r.renewal_date < CURRENT_DATE)::int AS lapsed_count ${base}`, P),
    db.query(`SELECT k.tier, COUNT(*)::int AS n, COALESCE(SUM(r.value),0)::float AS value ${base} AND ${OPEN} AND k.tier IS NOT NULL AND k.tier <> 'closed' GROUP BY k.tier`, P),
    db.query(`SELECT d->>'key' AS key, COUNT(*)::int AS n, COALESCE(SUM(r.value),0)::float AS value, ROUND(AVG((d->>'contribution')::numeric),1)::float AS avg_points
        FROM renewals r JOIN renewal_risk k ON k.renewal_id = r.id, jsonb_array_elements(k.factors->'top') d WHERE r.is_deleted = false${S} AND ${OPEN} AND k.tier IN ('high','critical') GROUP BY 1 ORDER BY value DESC LIMIT 6`, P),
    db.query(`SELECT a.severity, COUNT(*)::int AS n FROM renewal_anomalies a JOIN renewals r ON r.id = a.renewal_id WHERE r.is_deleted = false${S} AND a.status IN ('open','needs_review') GROUP BY a.severity`, P),
    db.query(`SELECT a.id, a.title, a.priority, a.due_date, a.owner_name, r.id AS renewal_id, r.client_name, r.value FROM renewal_actions a JOIN renewals r ON r.id = a.renewal_id WHERE r.is_deleted = false${S} AND a.status = 'pending'
        ORDER BY CASE a.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 ELSE 2 END, r.value DESC LIMIT 5`, P),
    db.query(`SELECT CASE WHEN h.action = 'renewed' OR (CASE WHEN h.action = 'stage_changed' THEN (h.new_data::jsonb)->>'kind' END) = 'won' THEN 'win' ELSE 'loss' END AS outcome, COUNT(DISTINCT r.id)::int AS n, COALESCE(SUM(r.value),0)::float AS value
        FROM renewal_history h JOIN renewals r ON r.id = h.renewal_id WHERE r.is_deleted = false${S} AND h.performed_at > NOW() - ($${P.length + 1} || ' days')::interval
          AND (h.action = 'renewed' OR (h.action = 'stage_changed' AND (CASE WHEN h.action = 'stage_changed' THEN (h.new_data::jsonb)->>'kind' END) IN ('won','lost','cancelled'))) GROUP BY 1`, [...P, String(days)]),
    db.query(`SELECT r.id, r.client_name, r.value, k.score AS now_score, k.tier AS now_tier, o.score AS was_score, o.tier AS was_tier FROM renewals r JOIN renewal_risk k ON k.renewal_id = r.id
        JOIN LATERAL (SELECT score, tier FROM renewal_risk_history h WHERE h.renewal_id = r.id AND h.recorded_on <= CURRENT_DATE - 7 ORDER BY h.recorded_on DESC LIMIT 1) o ON TRUE
        WHERE r.is_deleted = false${S} AND ${OPEN} AND k.score - o.score >= 15 AND k.tier IN ('high','critical') ORDER BY k.score - o.score DESC LIMIT 8`, P),
    db.query(`SELECT COUNT(*) FILTER (WHERE r.renewal_confirmation = 'renewed')::int AS won, COUNT(*) FILTER (WHERE r.renewal_confirmation IN ('lost','cancelled') OR (r.status = 'Expired' AND r.renewal_confirmation NOT IN ('renewed')))::int AS lost,
        COALESCE(SUM(r.total_sales_cost) FILTER (WHERE r.total_purchase_cost > 0),0)::float AS rev, COALESCE(SUM(r.total_sales_cost - r.total_purchase_cost) FILTER (WHERE r.total_purchase_cost > 0),0)::float AS profit,
        COALESCE(SUM(r.invoice_value) FILTER (WHERE r.invoice_status = 'Sent'),0)::float AS invoiced, COALESCE(SUM(LEAST(r.payment_amount, r.invoice_value)) FILTER (WHERE r.invoice_status = 'Sent'),0)::float AS paid
        ${base} AND r.renewal_date >= CURRENT_DATE - 90 AND r.renewal_date <= CURRENT_DATE + 30`, P),
    loadTargets(),
  ]);
  const e = exp.rows[0], tierMap = Object.fromEntries(tiers.rows.map(t => [t.tier, t]));
  const atRisk = (tierMap.high?.value || 0) + (tierMap.critical?.value || 0);
  const k = kp.rows[0];
  const rate = k.won + k.lost > 0 ? Math.round(k.won / (k.won + k.lost) * 1000) / 10 : null;
  const margin = k.rev > 0 ? Math.round(k.profit / k.rev * 1000) / 10 : null;
  const coll = k.invoiced > 0 ? Math.round(k.paid / k.invoiced * 1000) / 10 : null;
  const overdueShare = e.open + e.lapsed > 0 ? Math.round(e.lapsed / (e.open + e.lapsed) * 1000) / 10 : null;
  const kpi = (key, label, value, target, unit, higherBetter) => ({ key, label, value, target, unit, status: value === null ? 'nodata' : (higherBetter ? value >= target : value <= target) ? 'on_track' : 'behind' });
  const S2 = {
    days, generatedAt: new Date().toISOString(),
    exposure: { open: e.open, openCount: e.open_count, dueIn30: e.due30, dueIn60: e.due60, dueIn90: e.due90, lapsed: e.lapsed, lapsedCount: e.lapsed_count, atRisk, atRiskPct: e.open > 0 ? Math.round(atRisk / e.open * 1000) / 10 : 0, tiers: tiers.rows },
    changes: { days, wins: { count: wl.rows.find(x => x.outcome === 'win')?.n || 0, value: wl.rows.find(x => x.outcome === 'win')?.value || 0 }, losses: { count: wl.rows.find(x => x.outcome === 'loss')?.n || 0, value: wl.rows.find(x => x.outcome === 'loss')?.value || 0 }, worsened: worse.rows },
    drivers: drivers.rows.map(d => ({ key: d.key, label: DRIVER_LABEL[d.key] || d.key, renewals: d.n, value: d.value, avgPoints: d.avg_points })),
    anomalies: { ...Object.fromEntries(anoms.rows.map(a => [a.severity, a.n])), total: anoms.rows.reduce((a, b) => a + b.n, 0) },
    actions: acts.rows,
    kpis: [kpi('renewalRate', 'Renewal rate (last 90 days)', rate, targets.renewalRate, '%', true), kpi('margin', 'Margin', margin, targets.margin, '%', true), kpi('collectionRate', 'Collection rate', coll, targets.collectionRate, '%', true), kpi('overdueShare', 'Lapsed share of open value', overdueShare, targets.overdueShare, '%', false)],
    targets,
  };
  S2.anomalies.critical = S2.anomalies.critical || 0;
  S2.narrative = narrative(S2);
  S2.headline = `${lakh(S2.exposure.open)} open · ${lakh(S2.exposure.atRisk)} at risk · ${S2.exposure.lapsedCount} lapsed`;
  return S2;
}

export function summaryHtml(s) {
  const li = (arr) => arr.map(x => `<li>${String(x).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</li>`).join('');
  return `<h3>Renewal summary</h3><ul>${li(s.narrative)}</ul>${s.actions.length ? `<p><b>Do first</b></p><ul>${li(s.actions.map(a => `${a.title} — ${a.client_name} (${inr(a.value)})`))}</ul>` : ''}`;
}
