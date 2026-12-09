// Persistent "Dots" daemon: standing goals the user sets once, that keep watching and acting (within their
// authority level) until paused or cancelled. No LLM: the goal's monitoring_scope/standards are set at
// creation time by a small deterministic parser (parseGoalText below), and each heartbeat re-runs a plain
// SQL check against that scope — the same "day-1 rule engine, cold start" approach the rest of RMT uses.
import db from '../db.js';
import { runWithTenantContext } from '../context/tenantContext.js';
import { plan, GOALS } from './cognitive/planner.js';
import { TOOLS, detectEmailScenario, assertToolScope, ToolInputError, ToolScopeError } from './tools/registry.js';
import { buildScopeClause, isAdminLike } from '../utils/scope.js';
import { canViewCostAndMargin } from '../auth/permissions.js';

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
  // A separate boolean, not another scope.watch value — so it can combine with either of the above
  // (e.g. "watch overdue payments above ₹5L and draft follow-up emails for anything needing outreach")
  // without touching the existing watch-string matching at all.
  if (/\b(draft|write|prepare|send)\b.*\b(email|outreach|follow[- ]?up)\b/i.test(t) || /\boutreach\b/i.test(t)) {
    scope.outreach = true;
    const daysMatch = t.match(/\bwithin\s+(\d{1,3})\s*days?\b/i);
    if (daysMatch) standards.outreachWindowDays = Number(daysMatch[1]);
  }
  // draft_client_email is external_send — always proposed for approval regardless of authority_level
  // (tickDot enforces this directly below), so "automatically" here only ever affects read/reversible
  // tools like add_note, never whether an email draft needs a human to approve it.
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

export async function listUserDots(tenantId, userId, limit = 20) {
  const { rows } = await db.query(`SELECT id, title, status, authority_level, blocked_reason, last_heartbeat_at,
      next_wake_at, created_at
    FROM agent_dots WHERE tenant_id = $1 AND created_by = $2
    ORDER BY created_at DESC, id DESC LIMIT $3`, [tenantId, userId, limit]);
  return rows;
}

export async function setDotStatus(tenantId, dotId, userId, status, reason, expectedStatus = null) {
  if (!['active', 'paused', 'cancelled'].includes(status)) throw Object.assign(new Error('Invalid status.'), { status: 400 });
  const { rows: [updated] } = await db.query(`UPDATE agent_dots
    SET status = $4::text, blocked_reason = $5, updated_at = NOW(),
      next_wake_at = CASE WHEN $4::text = 'active' THEN NOW() ELSE next_wake_at END
    WHERE tenant_id = $1 AND id = $2 AND created_by = $3 AND ($6::text IS NULL OR status = $6)
    RETURNING *`, [tenantId, dotId, userId, status, status === 'paused' ? (reason || null) : null, expectedStatus]);
  if (updated) return updated;
  if (expectedStatus) {
    const found = await db.query('SELECT 1 FROM agent_dots WHERE tenant_id = $1 AND id = $2 AND created_by = $3', [tenantId, dotId, userId]);
    if (found.rowCount) throw Object.assign(new Error('Task status changed. Refresh the list and try again.'), { status: 409 });
  }
  throw Object.assign(new Error('Dot not found.'), { status: 404 });
}

async function assertStepVisible(step, ctx) {
  const { user, tenant } = ctx;
  if (user.role === 'ceo' || (step.dot_id && step.dot_owner !== user.id && !isAdminLike(user.role))) {
    throw new ToolScopeError('This approval is unavailable for your account.');
  }
  // Automated notes and draft previews may contain financial details recorded before access changed.
  if (step.dot_id && !canViewCostAndMargin(user, tenant)
    && (step.tool === 'add_note' || step.result?.scenario === 'payment_overdue')) {
    throw new ToolScopeError('This approval requires invoice access.');
  }
  return assertToolScope(step.tool, step.args, ctx);
}

export async function listPendingDotSteps(ctx, limit = 20) {
  if (!ctx.user?.tenantId || ctx.user.role === 'ceo') return [];
  const { rows } = await db.query(`SELECT s.*, d.created_by AS dot_owner
    FROM agent_dot_steps s LEFT JOIN agent_dots d ON d.id = s.dot_id AND d.tenant_id = s.tenant_id
    WHERE s.tenant_id = $1 AND s.status = 'pending'
      AND (s.dot_id IS NULL OR d.created_by = $2 OR $3::boolean)
    ORDER BY s.requested_at DESC LIMIT 100`, [ctx.user.tenantId, ctx.user.id, isAdminLike(ctx.user.role)]);
  const visible = [];
  for (const step of rows) {
    try {
      await assertStepVisible(step, ctx);
      const { dot_owner, ...publicStep } = step;
      visible.push(publicStep);
      if (visible.length >= limit) break;
    } catch (error) {
      if (!(error instanceof ToolScopeError || error instanceof ToolInputError)) throw error;
    }
  }
  return visible;
}

export async function decideDotStep(id, decision, { user, tenant }) {
  if (!/^[1-9]\d{0,17}$/.test(String(id))) throw new ToolInputError('Invalid step ID.');
  if (!user?.tenantId || user.role === 'ceo') throw new ToolScopeError('This approval is unavailable for your account.');
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { rows: [step] } = await client.query(`SELECT s.*, d.created_by AS dot_owner
      FROM agent_dot_steps s LEFT JOIN agent_dots d ON d.id = s.dot_id AND d.tenant_id = s.tenant_id
      WHERE s.id = $1 AND s.tenant_id = $2 FOR UPDATE OF s`, [id, user.tenantId]);
    if (!step) throw Object.assign(new Error('Step not found.'), { status: 404 });
    const ctx = { user, tenant, db: client };
    const args = await assertStepVisible(step, ctx);
    if (step.status !== 'pending') throw Object.assign(new Error(`Step ${id} was already ${step.status}.`), { status: 409 });

    let result;
    if (decision === 'approve') {
      const tool = TOOLS[step.tool];
      if (tool.risk === 'external_send' && !isAdminLike(user.role)) {
        throw new ToolScopeError('An administrator must approve this draft.');
      }
      if (step.tool === 'draft_client_email' && step.result?.preview && step.result?.draft) {
        const { preview, ...reviewedDraft } = step.result;
        result = reviewedDraft;
      } else {
        result = await tool.run(args, ctx);
      }
      if (result?.entityTable && result.ok) {
        await client.query(`INSERT INTO agent_write_log
          (tenant_id, dot_id, step_id, user_id, tool, entity_table, entity_id, before_data, after_data)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [user.tenantId, step.dot_id, step.id, user.id, step.tool, result.entityTable,
          String(result.entityId), JSON.stringify(result.before), JSON.stringify(result.after)]);
      }
      await client.query(`UPDATE agent_dot_steps SET status = 'done', result = $2, decided_by = $3, decided_at = NOW() WHERE id = $1`,
        [step.id, JSON.stringify(result), user.id]);
    } else {
      await client.query(`UPDATE agent_dot_steps SET status = 'rejected', decided_by = $2, decided_at = NOW() WHERE id = $1`, [step.id, user.id]);
    }
    await client.query('COMMIT');
    return { tool: step.tool, result };
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      await client.release(rollbackError);
    }
    throw error;
  } finally {
    await client.release();
  }
}

async function queueStep(dot, toolName, args, explanation) {
  const tool = TOOLS[toolName];
  // JSONB equality (not a text-cast string compare), so Postgres's own key normalisation on both sides
  // of the comparison can never make two logically-identical args objects look different.
  const dup = await db.query(`SELECT 1 FROM agent_dot_steps WHERE dot_id = $1 AND tool = $2 AND (status = 'pending' OR (status IN ('done','approved','rejected') AND requested_at > NOW() - INTERVAL '7 days')) AND args = $3::jsonb`, [dot.id, toolName, JSON.stringify(args)]);
  if (dup.rowCount) return null; // never queue the same proposed step twice (or re-propose one that was just approved or rejected, which would otherwise repeat every heartbeat)
  const { rows: [count] } = await db.query('SELECT COALESCE(MAX(step_index),0)::int + 1 AS n FROM agent_dot_steps WHERE dot_id = $1', [dot.id]);
  const { rows: [step] } = await db.query(`INSERT INTO agent_dot_steps (tenant_id, dot_id, step_index, tool, args, risk, explanation)
    SELECT tenant_id, id, $3, $4, $5, $6, $7
    FROM agent_dots WHERE tenant_id = $1 AND id = $2 AND status = 'active' RETURNING *`,
    [dot.tenant_id, dot.id, count.n, toolName, JSON.stringify(args), tool.risk, explanation]);
  return step;
}

/** One heartbeat for one dot: re-check its monitored condition, propose (or, if authority allows, auto-run)
 * read-only+reversible steps. External/destructive tools are ALWAYS proposed, never auto-run, regardless of
 * authority_level (§0.5 / v3 §0.5) — the dot cannot grant itself permission to send or delete. */
async function tickDot(dot) {
  const { rows: [owner] } = await db.query(`SELECT u.id, u.role, u.email, u.full_name AS "fullName",
      u.department_id AS "departmentId", u.tenant_id AS "tenantId", t.user_visibility, t.allow_user_view_cost
    FROM users u JOIN tenants t ON t.id = u.tenant_id
    WHERE u.tenant_id = $1 AND u.id = $2 AND u.is_active`, [dot.tenant_id, dot.created_by]);
  if (!owner || !['super_admin', 'dept_admin', 'user'].includes(owner.role)) {
    await db.query(`UPDATE agent_dots SET status = 'blocked', blocked_reason = $2, updated_at = NOW()
      WHERE id = $1 AND status = 'active'`, [dot.id, 'The task owner no longer has monitoring access.']);
    return 0;
  }

  const { user_visibility, allow_user_view_cost, ...user } = owner;
  const tenant = { user_visibility, allow_user_view_cost };
  const ctx = { user, tenant };
  const canReadFinance = canViewCostAndMargin(user, tenant);
  const scope = dot.monitoring_scope || {};
  const notices = [];
  if (canReadFinance && (scope.watch === 'overdue_payments' || scope.watch === 'both')) {
    const res = await TOOLS.list_overdue_payments.run({ minValue: dot.standards.minOverdueValue || 0 }, ctx);
    for (const r of res.rows.slice(0, 10)) {
      const step = await queueStep(dot, 'add_note', { renewalId: r.id, note: `Dot "${dot.title}": overdue payment of ${r.outstanding} crossed the watch threshold.` },
        `Overdue payment ${r.outstanding} on ${r.client_name} is above the ₹${Number(dot.standards.minOverdueValue || 0).toLocaleString('en-IN')} threshold you set.`);
      if (step) notices.push(step);
    }
  }
  if (scope.watch === 'renewal_rate' || scope.watch === 'both') {
    const { clause, params } = buildScopeClause(user, 1, 'r', tenant);
    const sc = await db.query(`SELECT COUNT(*) FILTER (WHERE r.renewal_confirmation = 'renewed')::int AS won,
        COUNT(*) FILTER (WHERE r.renewal_confirmation IN ('lost','cancelled'))::int AS lost
      FROM renewals r WHERE r.is_deleted = false AND r.renewal_date <= CURRENT_DATE${clause}`, params);
    const { won, lost } = sc.rows[0];
    const rate = won + lost > 0 ? (won / (won + lost)) * 100 : 100;
    if (rate < (dot.standards.minPct || 0)) {
      const step = await queueStep(dot, 'search_renewals', { tier: 'high' }, `Renewal rate is ${rate.toFixed(1)}%, below your ${dot.standards.minPct}% target. Here are the at-risk renewals most likely to be why.`);
      if (step) notices.push(step);
    }
  }
  if (scope.outreach) {
    const windowDays = dot.standards.outreachWindowDays || 14;
    const { clause, params } = buildScopeClause(user, 3, 'r', tenant);
    // Renewals that genuinely need a human touchpoint right now: an overdue invoice, a renewal date
    // closing in fast with nothing confirmed, or one that just lapsed in the last 30 days — the same
    // three "real" scenarios detectEmailScenario() recognizes (standard/thank-you aren't urgent
    // enough to proactively draft for; those stay available on-demand via chat).
    const { rows } = await db.query(`
      SELECT r.* FROM renewals r
      WHERE r.is_deleted = false
        AND r.renewal_confirmation NOT IN ('renewed','lost','cancelled','service_discontinued')
        AND (
          ($2::boolean AND r.invoice_status = 'Sent' AND COALESCE(r.payment_status,'No') <> 'Yes')
          OR r.renewal_date BETWEEN CURRENT_DATE AND CURRENT_DATE + ($1 || ' days')::interval
          OR (r.renewal_date < CURRENT_DATE AND r.renewal_date >= CURRENT_DATE - INTERVAL '30 days')
        )${clause}
      ORDER BY r.renewal_date ASC NULLS LAST
      LIMIT 8
    `, [windowDays, canReadFinance, ...params]);
    for (const r of rows) {
      const scenario = detectEmailScenario(canReadFinance ? r : { ...r, invoice_status: null });
      const step = await queueStep(dot, 'draft_client_email', { renewalId: r.id, scenario },
        `"${dot.title}": ${r.client_name}'s renewal (${r.unique_id}) needs outreach — ${scenario.replace(/_/g, ' ')}. Approval saves the reviewed draft.`);
      if (step) {
        // Generate the draft now so the pending card shows the real email, not just a description.
        // Stored in `result` (null while pending); the approve route reuses it so what was reviewed is what is saved.
        try {
          const preview = await TOOLS.draft_client_email.run({ renewalId: r.id, scenario }, ctx);
          await db.query("UPDATE agent_dot_steps SET result = $2 WHERE id = $1 AND status = 'pending'", [step.id, JSON.stringify({ ...preview, preview: true })]);
          step.result = { ...preview, preview: true };
        } catch (e) { console.error(`[dots] draft preview for step ${step.id} failed: ${e.message}`); }
        notices.push(step);
      }
    }
  }
  const blockedReason = !canReadFinance && ['overdue_payments', 'both'].includes(scope.watch)
    ? 'Invoice monitoring requires access to invoice figures.'
    : null;
  await db.query(`UPDATE agent_dots SET last_heartbeat_at = NOW(), next_wake_at = NOW() + ($2 || ' minutes')::interval,
    blocked_reason = $3 WHERE id = $1 AND status = 'active'`, [dot.id, HEARTBEAT_MINUTES, blockedReason]);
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
