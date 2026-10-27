// Orchestrates the renewal-intelligence run for one tenant: loads signals in bulk, scores every open renewal,
// detects anomalies, selects next-best-actions and stores the results. Must run inside a tenant context.
import db from '../../db.js';
import { getTenantId, runWithTenantContext } from '../../context/tenantContext.js';
import { normName } from '../smartImport/normalize.js';
import { resolveConfig } from './config.js';
import { computeRisk, isClosed, daysBetween } from './riskEngine.js';
import { detectAnomalies, buildIndexes, previousOf } from './anomalyDetector.js';
import { nextBestAction } from './nextAction.js';
import { runEscalations } from '../domain/service.js';
import { notify } from '../notify/engine.js';

const iso = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null);
const flat = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const chunks = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };
const BAD = new Set(['lost', 'cancelled']);

export async function loadConfig() {
  const { rows } = await db.query('SELECT industry, risk, anomaly FROM intel_config LIMIT 1');
  return resolveConfig(rows[0] || null);
}

const outcome = (r, today) => {
  if (r.renewal_confirmation === 'renewed' || r.status === 'Renewed') return 'good';
  if (BAD.has(r.renewal_confirmation)) return 'bad';
  if (r.renewal_date && iso(r.renewal_date) < today && r.status === 'Expired') return 'bad';
  return null; // still open
};

export async function recomputeCurrentTenant({ onlyIds = null, today = new Date().toISOString().slice(0, 10) } = {}) {
  const tenantId = getTenantId();
  if (!tenantId) throw new Error('recompute needs a tenant context');
  const t0 = Date.now();
  const cfg = await loadConfig();
  const { rows: renewals } = await db.query(
    `SELECT id, unique_id, client_name, service, product, renewal_date, value, owner, sales_email, client_email, contact_number, status, renewal_confirmation,
            quotation_number, invoice_status, invoice_number, invoice_value, invoice_sent_date, payment_status, payment_state, payment_amount,
            total_sales_cost, total_purchase_cost, sales_cost, follow_up_status, updated_at, created_by, department_id,
            day_30_sent, day_20_sent, day_15_sent, day_10_sent, day_5_sent, day_3_sent, day_0_sent
       FROM renewals WHERE is_deleted = false`);
  if (!renewals.length) return { renewals: 0, ms: Date.now() - t0 };

  const [{ rows: quotes }, { rows: visitRows }, { rows: histRows }, { rows: users }] = await Promise.all([
    db.query(`SELECT quotation_number, client_name, status, created_at, responded_at, COALESCE(discount_percent, 0) AS discount_percent FROM quotations WHERE status <> 'superseded'`),
    db.query(`SELECT renewal_id, MAX(COALESCE(check_out_time, check_in_time, start_time)) AS at FROM visits WHERE status IN ('checked_in','completed') GROUP BY renewal_id`),
    db.query(`SELECT renewal_id, MAX(performed_at) AS at FROM renewal_history WHERE performed_by IS NOT NULL AND action ILIKE '%follow%' GROUP BY renewal_id`),
    db.query(`SELECT id, full_name, role, department_id FROM users WHERE is_active = true`),
  ]);

  // --- lookups -------------------------------------------------------------------
  const quoteByNumber = new Map(), quoteByClient = new Map();
  for (const q of quotes) {
    if (q.quotation_number) quoteByNumber.set(q.quotation_number, q);
    const k = normName(q.client_name); const cur = quoteByClient.get(k);
    if (!cur || new Date(q.created_at) > new Date(cur.created_at)) quoteByClient.set(k, q);
  }
  const touchOf = new Map();
  for (const v of [...visitRows, ...histRows]) { const cur = touchOf.get(v.renewal_id); if (!cur || new Date(v.at) > cur) touchOf.set(v.renewal_id, new Date(v.at)); }
  const byClient = new Map(); const svcStats = new Map();
  for (const r of renewals) {
    const k = normName(r.client_name); (byClient.get(k) || byClient.set(k, []).get(k)).push(r);
    const o = outcome(r, today); const s = flat(r.service);
    if (o) { const st = svcStats.get(s) || { total: 0, bad: 0 }; st.total++; if (o === 'bad') st.bad++; svcStats.set(s, st); }
  }
  const idx = buildIndexes(renewals);
  const userByName = new Map(users.map(u => [String(u.full_name || '').toLowerCase(), u]));
  const adminsOf = (deptId) => users.filter(u => u.role === 'dept_admin' && u.department_id === deptId)[0] || users.find(u => u.role === 'super_admin') || null;
  const superAdmin = users.find(u => u.role === 'super_admin') || null;

  const { rows: pendingRows } = await db.query(`SELECT * FROM renewal_actions WHERE status = 'pending'`);
  const pendingBy = new Map(); for (const a of pendingRows) (pendingBy.get(a.renewal_id) || pendingBy.set(a.renewal_id, []).get(a.renewal_id)).push(a);
  const { rows: doneRows } = await db.query(`SELECT renewal_id, action_type FROM renewal_actions WHERE status IN ('done','dismissed') AND COALESCE(completed_at, updated_at) > NOW() - INTERVAL '7 days'`);
  const doneBy = new Map(); for (const a of doneRows) (doneBy.get(a.renewal_id) || doneBy.set(a.renewal_id, new Set()).get(a.renewal_id)).add(a.action_type);
  const { rows: anomRows } = await db.query(`SELECT id, renewal_id, type, fingerprint, status FROM renewal_anomalies`);
  const anomBy = new Map(anomRows.map(a => [`${a.renewal_id}|${a.type}|${a.fingerprint}`, a]));

  // --- per renewal ----------------------------------------------------------------
  const riskOut = [], anomIns = [], anomTouch = [], seen = new Set(), actionOps = { insert: [], update: [], supersede: [] }, notices = [];
  const target = onlyIds ? new Set(onlyIds) : null;
  let critical = 0, high = 0;

  for (const r of renewals) {
    if (target && !target.has(r.id)) continue;
    const nc = normName(r.client_name);
    const others = (byClient.get(nc) || []).filter(x => x.id !== r.id);
    let total = 0, bad = 0, last = null;
    for (const o of others) { const oc = outcome(o, today); if (!oc) continue; total++; if (oc === 'bad') bad++; if (!last || iso(o.renewal_date) > iso(last.d)) last = { d: o.renewal_date, bad: oc === 'bad' }; }
    const sv = svcStats.get(flat(r.service));
    const quote = quoteByNumber.get(r.quotation_number) || quoteByClient.get(nc);
    const touch = touchOf.get(r.id) || (r.follow_up_status ? new Date(r.updated_at) : null) || (quote ? new Date(quote.responded_at || quote.created_at) : null);
    const peers = idx.byClientService.get(`${nc}|${flat(r.service)}`) || [];
    const prev = previousOf(r, peers);
    const unpaid = r.invoice_status === 'Sent' && r.payment_status !== 'Yes' && r.payment_state !== 'paid';
    const signals = {
      lastTouchDays: touch ? Math.max(0, daysBetween(today, touch.toISOString().slice(0, 10))) : null,
      remindersSent: ['day_30_sent', 'day_20_sent', 'day_15_sent', 'day_10_sent', 'day_5_sent', 'day_3_sent', 'day_0_sent'].filter(k => r[k] === 'Yes').length,
      history: { total, bad, lastBad: !!last?.bad },
      serviceChurn: sv && sv.total >= 5 ? sv.bad / sv.total : null,
      quote: quote ? { count: 1, status: quote.status, sentLeadDays: r.renewal_date ? daysBetween(iso(r.renewal_date), iso(quote.created_at)) : null } : { count: 0 },
      prevValue: prev ? Number(prev.value) : 0,
      payment: { state: r.payment_state, outstanding: unpaid, overdueDays: unpaid && r.invoice_sent_date ? Math.max(0, daysBetween(today, iso(r.invoice_sent_date))) : 0, amount: Number(r.invoice_value) || 0 },
    };
    const risk = computeRisk(r, signals, cfg, today);
    riskOut.push({ id: r.id, risk });
    if (risk.tier === 'critical') critical++; else if (risk.tier === 'high') high++;

    // anomalies
    const m = idx.medians.get(flat(r.service)) || { median: 0, count: 0 };
    const found = detectAnomalies(r, { cfg: cfg.anomaly, today, peers, prev, quote: quote ? { discountPct: Number(quote.discount_percent) || 0, number: quote.quotation_number } : null, serviceMedian: m.median, serviceCount: m.count });
    let criticalAnomaly = null;
    for (const a of found) {
      const key = `${r.id}|${a.type}|${a.fingerprint}`; seen.add(key);
      const ex = anomBy.get(key);
      if (a.severity === 'critical' && (!ex || ['open', 'needs_review', 'auto_cleared'].includes(ex.status)) && !criticalAnomaly) criticalAnomaly = a.title;
      if (ex) anomTouch.push({ id: ex.id, a, reopen: ex.status === 'auto_cleared' });
      else { anomIns.push({ renewal_id: r.id, ...a }); if (a.severity === 'critical') notices.push({ renewal: r, a }); }
    }

    // next best action
    signals.criticalAnomaly = criticalAnomaly;
    const nba = nextBestAction(r, signals, risk, today, doneBy.get(r.id) || new Set());
    const pend = pendingBy.get(r.id) || [];
    if (nba.type === 'none') { for (const p of pend) actionOps.supersede.push(p.id); continue; }
    const ownerUser = (role) => {
      if (role === 'finance' || role === 'operations') return adminsOf(r.department_id);
      if (role === 'manager') return adminsOf(r.department_id);
      return userByName.get(String(r.owner || '').toLowerCase()) || (r.created_by ? users.find(u => u.id === r.created_by) : null) || adminsOf(r.department_id) || superAdmin;
    };
    const same = pend.find(p => p.action_type === nba.type);
    for (const p of pend) if (p !== same) actionOps.supersede.push(p.id);
    if (same) actionOps.update.push({ id: same.id, nba, owner: same.assigned_manually ? null : ownerUser(nba.owner_role) });
    else { const ou = ownerUser(nba.owner_role); actionOps.insert.push({ renewal_id: r.id, nba, owner: ou }); if (['critical', 'high'].includes(nba.priority) && ou) notices.push({ action: nba, renewal: r, user: ou }); }
  }

  // --- persist ---------------------------------------------------------------------
  for (const part of chunks(riskOut, 1500)) {
    const ids = part.map(p => p.id), scores = part.map(p => p.risk.score), tiers = part.map(p => p.risk.tier), factors = part.map(p => JSON.stringify({ all: p.risk.factors, top: p.risk.top, overrides: p.risk.overrides })), sums = part.map(p => p.risk.summary);
    await db.query(
      `INSERT INTO renewal_risk (renewal_id, tenant_id, score, tier, factors, summary, computed_at)
       SELECT x.id, $1, x.score, x.tier, x.f::jsonb, x.s, NOW() FROM unnest($2::int[], $3::int[], $4::text[], $5::text[], $6::text[]) AS x(id, score, tier, f, s)
       ON CONFLICT (renewal_id) DO UPDATE SET score = EXCLUDED.score, tier = EXCLUDED.tier, factors = EXCLUDED.factors, summary = EXCLUDED.summary, computed_at = NOW()`,
      [tenantId, ids, scores, tiers, factors, sums]);
    await db.query(
      `INSERT INTO renewal_risk_history (renewal_id, tenant_id, score, tier, recorded_on)
       SELECT x.id, $1, x.score, x.tier, CURRENT_DATE FROM unnest($2::int[], $3::int[], $4::text[]) AS x(id, score, tier)
       ON CONFLICT (renewal_id, recorded_on) DO UPDATE SET score = EXCLUDED.score, tier = EXCLUDED.tier`,
      [tenantId, ids, scores, tiers]);
  }
  for (const part of chunks(anomIns, 500)) {
    await db.query(
      `INSERT INTO renewal_anomalies (tenant_id, renewal_id, type, severity, title, details, recommendation, fingerprint)
       SELECT $1, x.rid, x.t, x.sev, x.title, x.d::jsonb, x.rec, x.fp FROM unnest($2::int[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[]) AS x(rid, t, sev, title, d, rec, fp)
       ON CONFLICT (renewal_id, type, fingerprint) DO NOTHING`,
      [tenantId, part.map(a => a.renewal_id), part.map(a => a.type), part.map(a => a.severity), part.map(a => a.title), part.map(a => JSON.stringify(a.details)), part.map(a => a.recommendation), part.map(a => a.fingerprint)]);
  }
  for (const part of chunks(anomTouch, 500)) {
    await db.query(
      `UPDATE renewal_anomalies t SET severity = x.sev, title = x.title, details = x.d::jsonb, last_seen_at = NOW(), status = CASE WHEN x.reopen THEN 'open' ELSE t.status END
         FROM unnest($1::int[], $2::text[], $3::text[], $4::text[], $5::boolean[]) AS x(id, sev, title, d, reopen) WHERE t.id = x.id`,
      [part.map(p => p.id), part.map(p => p.a.severity), part.map(p => p.a.title), part.map(p => JSON.stringify(p.a.details)), part.map(p => p.reopen)]);
  }
  // open anomalies that no longer apply clear themselves (reviewed ones are left alone)
  const stale = anomRows.filter(a => ['open', 'needs_review'].includes(a.status) && (!target || target.has(a.renewal_id)) && !seen.has(`${a.renewal_id}|${a.type}|${a.fingerprint}`)).map(a => a.id);
  for (const part of chunks(stale, 2000)) await db.query(`UPDATE renewal_anomalies SET status = 'auto_cleared' WHERE id = ANY($1)`, [part]);

  for (const part of chunks(actionOps.supersede, 2000)) await db.query(`UPDATE renewal_actions SET status = 'superseded', updated_at = NOW() WHERE id = ANY($1)`, [part]);
  for (const u of actionOps.update) {
    await db.query(`UPDATE renewal_actions SET title = $2, reason = $3, priority = $4, due_date = $5, owner_role = $6, owner_user_id = COALESCE($7, owner_user_id), owner_name = COALESCE($8, owner_name), updated_at = NOW() WHERE id = $1`,
      [u.id, u.nba.title, u.nba.reason, u.nba.priority, u.nba.due_date, u.nba.owner_role, u.owner?.id ?? null, u.owner?.full_name ?? null]);
  }
  for (const part of chunks(actionOps.insert, 500)) {
    await db.query(
      `INSERT INTO renewal_actions (tenant_id, renewal_id, action_type, title, reason, priority, owner_role, owner_user_id, owner_name, due_date)
       SELECT $1, x.rid, x.t, x.title, x.reason, x.pr, x.role, NULLIF(x.uid, 0), x.uname, x.due::date FROM unnest($2::int[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::int[], $9::text[], $10::text[]) AS x(rid, t, title, reason, pr, role, uid, uname, due)`,
      [tenantId, part.map(p => p.renewal_id), part.map(p => p.nba.type), part.map(p => p.nba.title), part.map(p => p.nba.reason), part.map(p => p.nba.priority), part.map(p => p.nba.owner_role), part.map(p => p.owner?.id || 0), part.map(p => p.owner?.full_name || null), part.map(p => p.nba.due_date)]);
  }

  // alerts: only for things that are new this run, capped so a first run cannot flood anyone. Delivery (in-app, email,
  // Teams/Slack, digests) is the notification engine's job, so each person's preferences apply.
  let sent = 0;
  const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
  for (const n of notices) {
    if (sent >= 60) break;
    try {
      if (n.action && n.user) await notify('new_action', { userIds: [n.user.id], renewalId: n.renewal.id, link: `/renewals/${n.renewal.id}`, vars: { client: n.renewal.client_name, action: n.action.title, reason: n.action.reason, due: n.action.due_date, priority: n.action.priority }, dedupeKey: `act:${n.renewal.id}:${n.action.type}` });
      else if (n.a) { const adm = adminsOf(n.renewal.department_id); if (adm) await notify('critical_anomaly', { userIds: [adm.id, ...(superAdmin && superAdmin.id !== adm.id ? [superAdmin.id] : [])], renewalId: n.renewal.id, link: `/renewals/${n.renewal.id}`, vars: { client: n.renewal.client_name, title: n.a.title, unique_id: n.renewal.unique_id }, dedupeKey: `anom:${n.renewal.id}:${n.a.type}` }); }
      sent++;
    } catch { /* an alert failing must never fail the run */ }
  }
  if (!target) {
    try {
      const { rows: overdue } = await db.query(`SELECT a.id, a.title, a.due_date, a.owner_user_id, r.id AS renewal_id, r.client_name FROM renewal_actions a JOIN renewals r ON r.id = a.renewal_id WHERE a.status = 'pending' AND a.owner_user_id IS NOT NULL AND a.due_date < CURRENT_DATE AND r.is_deleted = false LIMIT 100`);
      for (const o of overdue) await notify('action_overdue', { userIds: [o.owner_user_id], renewalId: o.renewal_id, link: `/renewals/${o.renewal_id}`, vars: { client: o.client_name, action: o.title, due: o.due_date }, dedupeKey: `overdue:${o.id}` });
    } catch { /* optional */ }
  }
  if (anomIns.length) {
    const crit = anomIns.filter(a => a.severity === 'critical' || a.severity === 'high').length;
    await db.query(`INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details, tenant_id) VALUES (NULL, 'anomaly_detected', 'renewals', 'BATCH', $1, $2)`, [`Renewal intelligence found ${anomIns.length} new anomalies (${crit} high/critical).`, tenantId]).catch(() => {});
  }
  let linked = 0;
  if (!target) { try { linked = await linkClients(renewals); } catch (e) { console.error('[clients]', e.message); } }
  let escalated = 0;
  if (!target) { try { escalated = await runEscalations(); } catch (e) { console.error('[escalations]', e.message); } }
  return { renewals: renewals.length, escalated, clientsLinked: linked, scored: riskOut.length, critical, high, newAnomalies: anomIns.length, clearedAnomalies: stale.length, newActions: actionOps.insert.length, ms: Date.now() - t0 };
}

/** Builds the customer master from renewals: one client per normalised name, every renewal linked to it. */
export async function linkClients(renewals) {
  const t = getTenantId();
  const { rows: unlinked } = await db.query(`SELECT id, client_name, client_email, contact_number, client_address, owner FROM renewals WHERE is_deleted = false AND client_id IS NULL`);
  if (!unlinked.length) return 0;
  const groups = new Map();
  for (const r of unlinked) { const k = normName(r.client_name); if (!k) continue; (groups.get(k) || groups.set(k, []).get(k)).push(r); }
  const { rows: pre } = await db.query("SELECT id, normalized_name, external_ids->'aliases' AS aliases FROM clients");
  const known = new Set(); for (const c of pre) { known.add(c.normalized_name); for (const a of c.aliases || []) known.add(a); }
  const keys = [...groups.keys()].filter(k => !known.has(k));
  for (const part of chunks(keys, 1000)) {
    const rows = part.map(k => { const g = groups.get(k); const first = (f) => g.map(x => x[f]).find(Boolean) || null; const names = {}; g.forEach(x => { names[x.client_name] = (names[x.client_name] || 0) + 1; }); return { k, name: Object.entries(names).sort((a, b) => b[1] - a[1])[0][0], email: first('client_email'), phone: first('contact_number'), address: first('client_address'), owner: first('owner') }; });
    await db.query(`INSERT INTO clients (tenant_id, name, normalized_name, email, phone, address, account_owner)
      SELECT $1, x.name, x.k, x.email, x.phone, x.address, x.owner FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[]) AS x(name, k, email, phone, address, owner)
      ON CONFLICT (tenant_id, normalized_name) DO NOTHING`, [t, rows.map(r => r.name), rows.map(r => r.k), rows.map(r => r.email), rows.map(r => r.phone), rows.map(r => r.address), rows.map(r => r.owner)]);
  }
  const { rows: cl } = await db.query("SELECT id, normalized_name, external_ids->'aliases' AS aliases FROM clients");
  const byKey = new Map(); for (const c of cl) { byKey.set(c.normalized_name, c.id); for (const a of c.aliases || []) byKey.set(a, c.id); }
  const ids = [], cids = [];
  for (const [k, g] of groups) { const cid = byKey.get(k); if (!cid) continue; for (const r of g) { ids.push(r.id); cids.push(cid); } }
  for (let i = 0; i < ids.length; i += 5000) await db.query(`UPDATE renewals r SET client_id = x.cid FROM unnest($1::int[], $2::int[]) AS x(id, cid) WHERE r.id = x.id`, [ids.slice(i, i + 5000), cids.slice(i, i + 5000)]);
  return ids.length;
}

// ── triggers ────────────────────────────────────────────────────────────────
const timers = new Map();
/** Debounced recompute after data changes ("real-time" without recomputing on every request). */
export function scheduleRecompute(tenantId, delayMs = 4000) {
  if (!tenantId || process.env.NODE_ENV === 'test') return;
  clearTimeout(timers.get(tenantId));
  timers.set(tenantId, setTimeout(() => {
    timers.delete(tenantId);
    runWithTenantContext({ tenantId, bypassRls: false }, () => recomputeCurrentTenant()).catch(e => console.error('[renewalIntel]', e.message));
  }, delayMs).unref());
}

export async function recomputeAllTenants() {
  const { rows: tenants } = await db.query("SELECT id, slug FROM tenants WHERE status = 'active'");
  for (const t of tenants) {
    try { await runWithTenantContext({ tenantId: t.id, tenantSlug: t.slug }, () => recomputeCurrentTenant()); }
    catch (e) { console.error(`[renewalIntel] ${t.slug}: ${e.message}`); }
  }
}
