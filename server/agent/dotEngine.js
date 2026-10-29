// Persistent "Dots" daemon: standing goals the user sets once, that keep watching and acting (within their
// authority level) until paused or cancelled. No LLM: the goal's monitoring_scope/standards are set at
// creation time by a small deterministic parser (parseGoalText below), and each heartbeat re-runs a plain
// SQL check against that scope — the same "day-1 rule engine, cold start" approach the rest of RMT uses.
import db from '../db.js';
import { runWithTenantContext } from '../context/tenantContext.js';
import { plan, GOALS } from './cognitive/planner.js';
import { TOOLS } from './tools/registry.js';

const HEARTBEAT_MINUTES = 15;

// ---- deterministic goal parsing (day-1, zero-token; §0.4 / v3 §7) -----------------------------------------
// Understands the two concrete shapes both specs give as the example: a risk/renewal-rate threshold, and an
// overdue-payment-above-value watch. Anything else is accepted as free text with authority_level = 'propose'
// and a monitoring_scope of {} (the daemon still heartbeats it, but takes no automatic action), which is an
// honest degrade rather than guessing at an unparsed goal.
export function parseGoalText(text) {
  const t = String(text || '');
  const scope = {}; const standards = {};
  const pctMatch = t.match(/(\d{1,3})\s*%/);
  if (/renewal(s)?\s*(rate|ratio)?\s*(above|over|at least|>=?)/i.test(t) && pctMatch) { scope.watch = 'renewal_rate'; standards.minPct = Number(pctMatch[1]); }
  const moneyMatch = t.match(/(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d+)?)\s*(l|lakh|cr|crore)?/i);
  if (/overdue|unpaid|collect/i.test(t) && moneyMatch) {
    let v = Number(moneyMatch[1].replace(/,/g, ''));
    if (/^l|lakh/i.test(moneyMatch[2] || '')) v *= 1e5; else if (/^cr|crore/i.test(moneyMatch[2] || '')) v *= 1e7;
    scope.watch = scope.watch ? 'both' : 'overdue_payments'; standards.minOverdueValue = v;
  }
  const authority = /\b(without asking|automatically|don'?t ask)\b/i.test(t) ? 'act_internal' : 'propose';
  return { monitoring_scope: scope, standards, authority_level: authority, understood: Object.keys(scope).length > 0 };
}

export async function createDot(tenantId, userId, title, goalText) {
  const parsed = parseGoalText(goalText);
  const { rows: [dot] } = await db.query(
    `INSERT INTO agent_dots (tenant_id, created_by, title, goal_text, monitoring_scope, standards, authority_level, next_wake_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7, NOW()) RETURNING *`,
    [tenantId, userId, title.slice(0, 255), goalText.slice(0, 2000), JSON.stringify(parsed.monitoring_scope), JSON.stringify(parsed.standards), parsed.authority_level]);
  return { dot, understood: parsed.understood };
}

export async function setDotStatus(tenantId, dotId, userId, status, reason) {
  if (!['active', 'paused', 'cancelled'].includes(status)) throw Object.assign(new Error('Invalid status.'), { status: 400 });
  const { rows: [dot] } = await db.query('SELECT * FROM agent_dots WHERE id = $1 AND tenant_id = $2', [dotId, tenantId]);
  if (!dot) throw Object.assign(new Error('Dot not found.'), { status: 404 });
  const { rows: [updated] } = await db.query('UPDATE agent_dots SET status = $2::text, blocked_reason = $3, updated_at = NOW(), next_wake_at = CASE WHEN $2::text = \'active\' THEN NOW() ELSE next_wake_at END WHERE id = $1 RETURNING *',
    [dotId, status, status === 'paused' ? (reason || null) : null]);
  return updated;
}

async function queueStep(dot, toolName, args, explanation) {
  const tool = TOOLS[toolName];
  // JSONB equality (not a text-cast string compare), so Postgres's own key normalisation on both sides
  // of the comparison can never make two logically-identical args objects look different.
  const dup = await db.query(`SELECT 1 FROM agent_dot_steps WHERE dot_id = $1 AND tool = $2 AND status = 'pending' AND args = $3::jsonb`, [dot.id, toolName, JSON.stringify(args)]);
  if (dup.rowCount) return null; // never queue the same proposed step twice
  const { rows: [count] } = await db.query('SELECT COALESCE(MAX(step_index),0)::int + 1 AS n FROM agent_dot_steps WHERE dot_id = $1', [dot.id]);
  const { rows: [step] } = await db.query(`INSERT INTO agent_dot_steps (tenant_id, dot_id, step_index, tool, args, risk, explanation) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [dot.tenant_id, dot.id, count.n, toolName, JSON.stringify(args), tool.risk, explanation]);
  return step;
}

/** One heartbeat for one dot: re-check its monitored condition, propose (or, if authority allows, auto-run)
 * read-only+reversible steps. External/destructive tools are ALWAYS proposed, never auto-run, regardless of
 * authority_level (§0.5 / v3 §0.5) — the dot cannot grant itself permission to send or delete. */
async function tickDot(dot) {
  const scope = dot.monitoring_scope || {};
  const notices = [];
  if (scope.watch === 'overdue_payments' || scope.watch === 'both') {
    const res = await TOOLS.list_overdue_payments.run({ minValue: dot.standards.minOverdueValue || 0 }, { user: { id: dot.created_by, role: 'super_admin', tenantId: dot.tenant_id }, tenant: null });
    for (const r of res.rows.slice(0, 10)) {
      const step = await queueStep(dot, 'add_note', { renewalId: r.id, note: `Dot "${dot.title}": overdue payment of ${r.outstanding} crossed the watch threshold.` },
        `Overdue payment ${r.outstanding} on ${r.client_name} is above the ₹${dot.standards.minOverdueValue.toLocaleString('en-IN')} threshold you set.`);
      if (step) notices.push(step);
    }
  }
  if (scope.watch === 'renewal_rate' || scope.watch === 'both') {
    const sc = await db.query(`SELECT COUNT(*) FILTER (WHERE renewal_confirmation = 'renewed')::int AS won, COUNT(*) FILTER (WHERE renewal_confirmation IN ('lost','cancelled'))::int AS lost FROM renewals WHERE is_deleted = false AND renewal_date <= CURRENT_DATE`);
    const { won, lost } = sc.rows[0];
    const rate = won + lost > 0 ? (won / (won + lost)) * 100 : 100;
    if (rate < (dot.standards.minPct || 0)) {
      const step = await queueStep(dot, 'search_renewals', { tier: 'high' }, `Renewal rate is ${rate.toFixed(1)}%, below your ${dot.standards.minPct}% target. Here are the at-risk renewals most likely to be why.`);
      if (step) notices.push(step);
    }
  }
  await db.query('UPDATE agent_dots SET last_heartbeat_at = NOW(), next_wake_at = NOW() + ($2 || \' minutes\')::interval WHERE id = $1', [dot.id, HEARTBEAT_MINUTES]);
  return notices.length;
}

export async function runDueDots() {
  const { rows: tenants } = await db.query("SELECT DISTINCT tenant_id FROM agent_dots WHERE status = 'active' AND (next_wake_at IS NULL OR next_wake_at <= NOW())");
  let ticked = 0;
  for (const { tenant_id } of tenants) {
    await runWithTenantContext({ tenantId: tenant_id }, async () => {
      const { rows: dots } = await db.query("SELECT * FROM agent_dots WHERE tenant_id = $1 AND status = 'active' AND (next_wake_at IS NULL OR next_wake_at <= NOW())", [tenant_id]);
      for (const dot of dots) { try { await tickDot(dot); ticked++; } catch (e) { console.error(`[dots] ${dot.id}: ${e.message}`); } }
    });
  }
  return ticked;
}

export { plan, GOALS };
