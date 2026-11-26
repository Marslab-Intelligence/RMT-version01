import { canViewCostAndMargin } from '../../auth/permissions.js';
// Scoped tool registry — the agent's "hands". Every handler takes (args, ctx) where ctx = { db, user, tenant }
// and goes through the exact same buildScopeClause/assertRecordVisible rules every other route uses, so the
// agent can never see or do more than the signed-in user. Each tool declares:
//   - preconditions(state) -> bool / effects(state) -> patch   — used by the GOAP planner to chain tools
//   - risk: 'read' | 'write_reversible' | 'external_send' | 'destructive'  — used by the approval gate
//   - args: a tiny hand-rolled schema (no network dep) validated before the handler runs
import db from '../../db.js';
import { buildScopeClause, isRecordVisibleToUser, isAdminLike } from '../../utils/scope.js';
import { marginOf } from '../../services/renewalIntel/financeIntel.js';
import { sanitizeContext } from '../cognitive/injectionGuard.js';
import { draftScenarioEmail } from '../../services/nemotronService.js';

export class ToolInputError extends Error {}
export class ToolScopeError extends Error {}

// --- tiny arg validator: {field: {type, required, max}} -------------------------------------------------
function validate(schema, args) {
  const out = {};
  for (const [k, def] of Object.entries(schema)) {
    let v = args?.[k];
    if (v === undefined || v === null || v === '') {
      if (def.required) throw new ToolInputError(`"${k}" is required.`);
      if (def.default !== undefined) v = def.default; else continue;
    }
    if (def.type === 'int') { v = parseInt(v, 10); if (!Number.isFinite(v)) throw new ToolInputError(`"${k}" must be a number.`); }
    else if (def.type === 'number') { v = Number(v); if (!Number.isFinite(v)) throw new ToolInputError(`"${k}" must be a number.`); }
    else if (def.type === 'string') { v = String(v).slice(0, def.max || 500); }
    else if (def.type === 'enum') { if (!def.values.includes(v)) throw new ToolInputError(`"${k}" must be one of ${def.values.join(', ')}.`); }
    out[k] = v;
  }
  return out;
}

async function loadRenewal(tool, { id }, { user, tenant }) {
  const { rows } = await db.query('SELECT * FROM renewals WHERE id = $1 AND is_deleted = false', [parseInt(id, 10)]);
  const r = rows[0];
  if (!r) throw new ToolInputError(`No renewal with id ${id}.`);
  if (!isRecordVisibleToUser(r, user, tenant)) throw new ToolScopeError(`"${tool}" is not allowed to see renewal ${id} — it is outside your scope.`);
  return r;
}

const money = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;

/** Scenario a renewal is actually in right now, inferred from its own fields — not a tone picker.
 * Shared by the tool itself (when no scenario is given) and the Dots heartbeat (so the pending-queue
 * explanation can say what situation the draft is for before anyone opens it). */
export function detectEmailScenario(r) {
  if (r.invoice_status === 'Sent' && r.payment_status !== 'Yes') return 'payment_overdue';
  if (r.renewal_confirmation === 'renewed') return 'thank_you_renewed';
  if (r.renewal_date) {
    const daysLeft = Math.ceil((new Date(r.renewal_date) - new Date()) / (1000 * 60 * 60 * 24));
    if (daysLeft < 0) return 'lapsed_winback';
    if (daysLeft <= 7) return 'about_to_expire';
  }
  return 'standard_checkin';
}
export const EMAIL_SCENARIOS = ['standard_checkin', 'payment_overdue', 'about_to_expire', 'lapsed_winback', 'thank_you_renewed'];

export async function buildEmailDraft(r, { tone = 'neutral', scenario } = {}) {
  scenario = scenario || detectEmailScenario(r);
  const renewalDateStr = r.renewal_date ? new Date(r.renewal_date).toLocaleDateString('en-IN') : 'soon';
  const outstanding = Number(r.invoice_value || 0) - Number(r.payment_amount || 0);
  const FALLBACK_LINES = {
    payment_overdue: outstanding > 0 ? `We show an outstanding balance of ₹${Math.round(outstanding).toLocaleString('en-IN')} on this account. Could you help us get that settled, and let us know your renewal plans at the same time?` : 'We show an outstanding balance on this account — could you help us get that settled?',
    about_to_expire: `The ${renewalDateStr} renewal date is coming up fast and we haven't heard back yet — could we get a quick decision or a call before then?`,
    lapsed_winback: `We noticed the ${r.service} renewal passed its date without being renewed. No worries — happy to help pick it back up whenever works for you.`,
    thank_you_renewed: `Thanks for confirming the ${r.service} renewal! Let us know if you have any questions about next steps.`,
    standard_checkin: `Wanted to check in about the ${r.service} renewal due ${renewalDateStr}. ${tone === 'urgent' ? 'This is time-sensitive, so a quick response would help a lot.' : 'Happy to help with anything you need to move this forward.'}`,
  };
  const fallbackSubject = `${scenario === 'thank_you_renewed' ? 'Thank you' : 'Following up'} — ${r.service} renewal (${r.unique_id})`;
  const fallbackBody = `Hi,\n\n${FALLBACK_LINES[scenario] || FALLBACK_LINES.standard_checkin}\n\nThanks.`;
  // Real generated draft when the model server is reachable; template fallback otherwise — never
  // sent either way, always goes through the normal approval UI before dispatch.
  const generated = await draftScenarioEmail({ renewal: r, tone, scenario }).catch(() => null);
  const subject = generated?.subject || fallbackSubject;
  const body = generated?.body || fallbackBody;
  return { draft: { to: r.client_email, subject, body }, scenario, generatedByAI: !!generated, citation: [{ table: 'renewals', id: r.id }] };
}

export const TOOLS = {
  // ── read tools ──────────────────────────────────────────────────────────────────────────────────────
  summarize_renewals: {
    risk: 'read', description: 'Count open, high-risk and upcoming renewals in scope.',
    args: {},
    preconditions: () => true, effects: (state) => state,
    async run(_args, { user, tenant }) {
      if (!user?.tenantId) throw new ToolScopeError('Tenant scope is required.');
      const { clause, params } = buildScopeClause(user, 1, 'r', tenant);
      const { rows: [stats] } = await db.query(`SELECT COUNT(*)::int AS open,
          COUNT(*) FILTER (WHERE k.tier IN ('high', 'critical'))::int AS at_risk,
          COUNT(*) FILTER (WHERE r.renewal_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 30)::int AS due_soon
        FROM renewals r LEFT JOIN renewal_risk k ON k.renewal_id = r.id
        WHERE r.is_deleted = false
          AND r.renewal_confirmation NOT IN ('renewed','lost','cancelled','service_discontinued')${clause}`, params);
      return stats;
    },
  },
  summarize_unpaid_invoices: {
    risk: 'read', description: 'Count unpaid invoices and total outstanding balance in scope.',
    args: {},
    preconditions: () => true, effects: (state) => state,
    async run(_args, { user, tenant }) {
      if (!user?.tenantId || !canViewCostAndMargin(user, tenant)) throw new ToolScopeError('Invoice figures are restricted for this account.');
      const { clause, params } = buildScopeClause(user, 1, 'r', tenant);
      const { rows: [stats] } = await db.query(`SELECT COUNT(*)::int AS unpaid,
          COALESCE(SUM(r.invoice_value - COALESCE(r.payment_amount, 0)), 0) AS outstanding
        FROM renewals r WHERE r.is_deleted = false AND r.invoice_status = 'Sent'
          AND COALESCE(r.payment_status, 'No') <> 'Yes'
          AND COALESCE(r.payment_amount, 0) < COALESCE(r.invoice_value, 0)${clause}`, params);
      return stats;
    },
  },
  search_renewals: {
    risk: 'read', description: 'Search renewals by client name, status or risk tier.',
    args: { q: { type: 'string', max: 120 }, tier: { type: 'enum', values: ['critical', 'high', 'medium', 'low'] }, limit: { type: 'int', default: 20 } },
    preconditions: () => true, effects: (s) => ({ ...s, hasSearchResults: true }),
    async run(rawArgs, ctx) {
      const { q, tier, limit } = validate(this.args, rawArgs);
      const sc = buildScopeClause(ctx.user, 1, 'r', ctx.tenant);
      const params = [...sc.params]; let where = `r.is_deleted = false${sc.clause}`;
      if (q) { params.push(`%${q}%`); where += ` AND r.client_name ILIKE $${params.length}`; }
      if (tier) { params.push(tier); where += ` AND k.tier = $${params.length}`; }
      const { rows } = await db.query(`SELECT r.id, r.unique_id, r.client_name, r.service, r.renewal_date, r.value, k.tier, k.score
        FROM renewals r LEFT JOIN renewal_risk k ON k.renewal_id = r.id WHERE ${where} ORDER BY r.renewal_date LIMIT ${Math.min(50, limit)}`, params);
      return { rows, citation: rows.map((r) => ({ table: 'renewals', id: r.id })) };
    },
  },
  get_renewal: {
    risk: 'read', description: 'Full detail for one renewal, with a sanitised view of its notes.',
    args: { id: { type: 'int', required: true } },
    preconditions: () => true, effects: (s) => ({ ...s, renewalLoaded: true }),
    async run(rawArgs, ctx) {
      const { id } = validate(this.args, rawArgs);
      const r = await loadRenewal('get_renewal', { id }, ctx);
      const { fields, flagged } = sanitizeContext({ description: r.description, follow_up_remarks: r.follow_up_remarks });
      return { renewal: { ...r, ...fields }, contentFlagged: flagged, citation: [{ table: 'renewals', id: r.id }] };
    },
  },
  renewal_risk: {
    risk: 'read', description: 'Current risk score and explanation for a renewal.',
    args: { id: { type: 'int', required: true } },
    preconditions: (s) => s.renewalLoaded === true, effects: (s) => ({ ...s, riskKnown: true }),
    async run(rawArgs, ctx) {
      const { id } = validate(this.args, rawArgs);
      await loadRenewal('renewal_risk', { id }, ctx);
      const { rows } = await db.query('SELECT score, tier, summary, factors FROM renewal_risk WHERE renewal_id = $1', [id]);
      if (!rows[0]) return { known: false };
      return { ...rows[0], citation: [{ table: 'renewal_risk', id }] };
    },
  },
  list_anomalies: {
    risk: 'read', description: 'Open anomalies for a renewal, or across everything in scope.',
    args: { id: { type: 'int' }, severity: { type: 'enum', values: ['critical', 'high', 'medium', 'low'] } },
    preconditions: () => true, effects: (s) => ({ ...s, anomaliesKnown: true }),
    async run(rawArgs, ctx) {
      const { id, severity } = validate(this.args, rawArgs);
      const sc = buildScopeClause(ctx.user, 1, 'r', ctx.tenant);
      const params = [...sc.params]; let where = `r.is_deleted = false AND a.status IN ('open','needs_review')${sc.clause}`;
      if (id) { params.push(parseInt(id, 10)); where += ` AND a.renewal_id = $${params.length}`; }
      if (severity) { params.push(severity); where += ` AND a.severity = $${params.length}`; }
      const { rows } = await db.query(`SELECT a.id, a.renewal_id, a.type, a.severity, a.title, a.recommendation, r.client_name, r.unique_id
        FROM renewal_anomalies a JOIN renewals r ON r.id = a.renewal_id WHERE ${where} ORDER BY a.detected_at DESC LIMIT 25`, params);
      return { rows, citation: rows.map((a) => ({ table: 'renewal_anomalies', id: a.id })) };
    },
  },
  suggest_next_actions: {
    risk: 'read', description: 'The pending next-best-action for a renewal, or the top few across scope.',
    args: { id: { type: 'int' } },
    preconditions: () => true, effects: (s) => ({ ...s, actionsKnown: true }),
    async run(rawArgs, ctx) {
      const { id } = validate(this.args, rawArgs);
      const sc = buildScopeClause(ctx.user, 1, 'r', ctx.tenant);
      const params = [...sc.params]; let where = `r.is_deleted = false AND a.status = 'pending'${sc.clause}`;
      if (id) { params.push(parseInt(id, 10)); where += ` AND a.renewal_id = $${params.length}`; }
      const { rows } = await db.query(`SELECT a.id, a.renewal_id, a.title, a.reason, a.priority, a.due_date, a.owner_name, r.client_name
        FROM renewal_actions a JOIN renewals r ON r.id = a.renewal_id WHERE ${where} ORDER BY CASE a.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 ELSE 2 END LIMIT 10`, params);
      return { rows, citation: rows.map((a) => ({ table: 'renewal_actions', id: a.id })) };
    },
  },
  list_overdue_payments: {
    risk: 'read', description: 'Renewals with an invoice outstanding for value > threshold.',
    args: { minValue: { type: 'number', default: 0 } },
    preconditions: () => true, effects: (s) => ({ ...s, paymentsKnown: true }),
    async run(rawArgs, ctx) {
      const { minValue } = validate(this.args, rawArgs);
      const sc = buildScopeClause(ctx.user, 1, 'r', ctx.tenant);
      const { rows } = await db.query(`SELECT r.id, r.unique_id, r.client_name, r.invoice_value, r.payment_amount, r.invoice_sent_date
        FROM renewals r WHERE r.is_deleted = false AND r.invoice_status = 'Sent' AND COALESCE(r.payment_status,'No') <> 'Yes'
          AND COALESCE(r.invoice_value,0) - COALESCE(r.payment_amount,0) > $${sc.params.length + 1}${sc.clause} ORDER BY r.invoice_sent_date LIMIT 25`, [...sc.params, minValue]);
      return { rows: rows.map((r) => ({ ...r, outstanding: money(Number(r.invoice_value || 0) - Number(r.payment_amount || 0)) })), citation: rows.map((r) => ({ table: 'renewals', id: r.id })) };
    },
  },

  // ── write tools (reversible, 24h undo, need confirm) ───────────────────────────────────────────────────
  schedule_followup: {
    risk: 'write_reversible', description: 'Postpone a renewal\'s pending action to a new due date.',
    args: { renewalId: { type: 'int', required: true }, dueDate: { type: 'string', required: true, max: 10 } },
    scopeArg: { field: 'renewalId', table: 'renewals' },
    preconditions: (s) => s.renewalLoaded === true, effects: (s) => ({ ...s, followupScheduled: true }),
    async run(rawArgs, ctx) {
      const { renewalId, dueDate } = validate(this.args, rawArgs);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) throw new ToolInputError('dueDate must be YYYY-MM-DD.');
      const r = await loadRenewal('schedule_followup', { id: renewalId }, ctx);
      const { rows: [before] } = await db.query(`SELECT id, due_date FROM renewal_actions WHERE renewal_id = $1 AND status = 'pending' ORDER BY id DESC LIMIT 1`, [renewalId]);
      if (!before) throw new ToolInputError('There is no pending action on this renewal to reschedule.');
      await db.query('UPDATE renewal_actions SET due_date = $2, updated_at = NOW() WHERE id = $1', [before.id, dueDate]);
      return { ok: true, before: { due_date: before.due_date }, after: { due_date: dueDate }, entityTable: 'renewal_actions', entityId: before.id, citation: [{ table: 'renewal_actions', id: before.id }] };
    },
  },
  add_note: {
    risk: 'write_reversible', description: 'Add a note to a renewal\'s history (does not change any field).',
    args: { renewalId: { type: 'int', required: true }, note: { type: 'string', required: true, max: 2000 } },
    scopeArg: { field: 'renewalId', table: 'renewals' },
    preconditions: (s) => s.renewalLoaded === true, effects: (s) => ({ ...s, noteAdded: true }),
    async run(rawArgs, ctx) {
      const { renewalId, note } = validate(this.args, rawArgs);
      const r = await loadRenewal('add_note', { id: renewalId }, ctx);
      const { rows: [row] } = await db.query(`INSERT INTO renewal_history (renewal_id, action, new_data, performed_by) VALUES ($1,'agent_note',$2,$3) RETURNING id`,
        [renewalId, JSON.stringify({ note, actor: 'agent_on_behalf_of_user' }), ctx.user.id]);
      return { ok: true, before: null, after: { note }, entityTable: 'renewal_history', entityId: row.id, citation: [{ table: 'renewal_history', id: row.id }] };
    },
  },
  dismiss_anomaly: {
    risk: 'write_reversible', description: 'Mark an anomaly reviewed (approved / action taken).',
    args: { anomalyId: { type: 'int', required: true }, status: { type: 'enum', required: true, values: ['approved', 'action_taken', 'needs_review'] }, notes: { type: 'string', max: 500 } },
    scopeArg: { field: 'anomalyId', table: 'renewal_anomalies' },
    preconditions: (s) => s.anomaliesKnown === true, effects: (s) => ({ ...s, anomalyDismissed: true }),
    async run(rawArgs, ctx) {
      const { anomalyId, status, notes } = validate(this.args, rawArgs);
      const { rows: [a] } = await db.query('SELECT a.*, r.department_id, r.owner, r.sales_email FROM renewal_anomalies a JOIN renewals r ON r.id = a.renewal_id WHERE a.id = $1', [anomalyId]);
      if (!a) throw new ToolInputError(`No anomaly with id ${anomalyId}.`);
      if (!isRecordVisibleToUser(a, ctx.user, ctx.tenant)) throw new ToolScopeError('That anomaly is outside your scope.');
      if (a.severity === 'critical' && status === 'approved' && !isAdminLike(ctx.user.role)) throw new ToolScopeError('A critical anomaly can only be approved by an admin.');
      await db.query('UPDATE renewal_anomalies SET status = $2, notes = COALESCE($3, notes), reviewed_by = $4, reviewed_at = NOW() WHERE id = $1', [anomalyId, status, notes || null, ctx.user.id]);
      return { ok: true, before: { status: a.status }, after: { status }, entityTable: 'renewal_anomalies', entityId: anomalyId, citation: [{ table: 'renewal_anomalies', id: anomalyId }] };
    },
  },

  // ── external tools (always require per-use approval, never auto-sent) ─────────────────────────────────
  draft_client_email: {
    risk: 'external_send', description: 'Draft (not send) a scenario-appropriate follow-up email to a renewal\'s client.',
    args: {
      renewalId: { type: 'int', required: true },
      tone: { type: 'enum', values: ['neutral', 'urgent', 'friendly'], default: 'neutral' },
      scenario: { type: 'enum', values: EMAIL_SCENARIOS },
    },
    scopeArg: { field: 'renewalId', table: 'renewals' },
    preconditions: (s) => s.renewalLoaded === true, effects: (s) => ({ ...s, draftReady: true }),
    async run(rawArgs, ctx) {
      const { renewalId, tone, scenario: scenarioArg } = validate(this.args, rawArgs);
      const r = await loadRenewal('draft_client_email', { id: renewalId }, ctx);
      return buildEmailDraft(r, { tone, scenario: scenarioArg });
    },
  },
};

/** Scope-checks a tool's target record BEFORE a write/external step is ever queued — not just at approval
 * time. Without this, a user could plant a pending request (visible in the shared approval queue, and
 * naming a real record) against a renewal outside their scope; only the eventual approve would reject it,
 * by which point it has already leaked into the queue. Read tools self-check inside run() and don't need this. */
export async function assertToolScope(toolName, args, ctx) {
  const tool = TOOLS[toolName];
  if (!tool?.scopeArg) return; // nothing to check for this tool
  const { field, table } = tool.scopeArg;
  const id = parseInt(args?.[field], 10);
  if (!Number.isFinite(id)) throw new ToolInputError(`"${field}" is required.`);
  const row = table === 'renewal_anomalies'
    ? (await db.query('SELECT a.*, r.department_id, r.owner, r.sales_email FROM renewal_anomalies a JOIN renewals r ON r.id = a.renewal_id WHERE a.id = $1', [id])).rows[0]
    : (await db.query('SELECT * FROM renewals WHERE id = $1 AND is_deleted = false', [id])).rows[0];
  if (!row) throw new ToolInputError(`No ${table === 'renewal_anomalies' ? 'anomaly' : 'renewal'} with id ${id}.`);
  if (!isRecordVisibleToUser(row, ctx.user, ctx.tenant)) throw new ToolScopeError(`"${toolName}" is not allowed to touch ${table === 'renewal_anomalies' ? 'anomaly' : 'renewal'} ${id} — it is outside your scope.`);
}

export function listToolsForRole(role) {
  // external_send and destructive tools exist for all roles to request; the approval gate decides who may confirm them.
  return Object.entries(TOOLS).map(([name, t]) => ({ name, risk: t.risk, description: t.description, args: t.args }));
}
