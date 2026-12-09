import { z } from 'zod';
import { canViewCostAndMargin, sanitizeRenewalForUser } from '../../auth/permissions.js';
// Scoped tool registry — the agent's "hands". Every handler takes (args, ctx) where ctx = { db, user, tenant }
// and goes through the exact same buildScopeClause/assertRecordVisible rules every other route uses, so the
// agent can never see or do more than the signed-in user. Each tool declares:
//   - preconditions(state) -> bool / effects(state) -> patch   — used by the GOAP planner to chain tools
//   - risk: 'read' | 'write_reversible' | 'external_send' | 'destructive'  — used by the approval gate
//   - args and output schemas validated at the registry boundary
import db from '../../db.js';
import { buildScopeClause, isRecordVisibleToUser, isAdminLike } from '../../utils/scope.js';
import { sanitizeContext } from '../cognitive/injectionGuard.js';
import { draftScenarioEmail } from '../../services/nemotronService.js';

export class ToolInputError extends Error {}
export class ToolScopeError extends Error {}

const toolRoles = ['super_admin', 'dept_admin', 'user', 'ceo'];
const financeAnomalyTypes = ['LOW_MARGIN', 'PAYMENT_OVERDUE', 'PAYMENT_MISMATCH'];

function canUse(tool, user, tenant) {
  return Boolean(user?.tenantId && tool && (!tenant?.id || tenant.id === user.tenantId)
    && toolRoles.includes(user.role) && (user.role !== 'ceo' || tool.risk === 'read')
    && (!tool.finance || canViewCostAndMargin(user, tenant)));
}

function requireAvailable(tool, user, tenant) {
  if (!canUse(tool, user, tenant)) throw new ToolScopeError('This tool is unavailable for your account.');
}

function withoutRestrictedFinance(record, user, tenant) {
  if (canViewCostAndMargin(user, tenant)) return record;
  const visible = sanitizeRenewalForUser(record, user, tenant);
  for (const key of Object.keys(visible)) {
    if (/^(?:invoice|payment)_/.test(key)) delete visible[key];
  }
  return visible;
}

// --- tiny arg validator: {field: {type, required, max}} -------------------------------------------------
function validate(schema, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    throw new ToolInputError('Tool arguments must be an object.');
  }
  for (const key of Object.keys(args)) {
    if (!Object.hasOwn(schema, key)) throw new ToolInputError(`Unknown tool argument "${key}".`);
  }
  const out = {};
  for (const [k, def] of Object.entries(schema)) {
    let v = args?.[k];
    if (v === undefined || v === null || v === '') {
      if (def.required) throw new ToolInputError(`"${k}" is required.`);
      if (def.default !== undefined) v = def.default; else continue;
    }
    if (def.type === 'int' || def.type === 'number') {
      if (typeof v !== 'number' && (typeof v !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(v))) {
        throw new ToolInputError(`"${k}" must be a number.`);
      }
      v = Number(v);
      if (!Number.isFinite(v) || (def.type === 'int' && (!Number.isInteger(v) || v < 1 || v > 2147483647))) {
        throw new ToolInputError(`"${k}" is outside the supported range.`);
      }
      if (def.type === 'int' && def.max !== undefined) v = Math.min(v, def.max);
    } else if (def.type === 'string') {
      if (typeof v !== 'string' || v.length > def.max) {
        throw new ToolInputError(`"${k}" must be text up to ${def.max} characters.`);
      }
      if (def.format === 'date') {
        const date = new Date(v);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v.startsWith('0000-')
          || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== v) {
          throw new ToolInputError(`"${k}" must be a valid date in YYYY-MM-DD format.`);
        }
      }
    } else if (def.type === 'enum' && !def.values.includes(v)) {
      throw new ToolInputError(`"${k}" must be one of ${def.values.join(', ')}.`);
    }
    out[k] = v;
  }
  return out;
}

async function loadRenewal(tool, { id }, { user, tenant, db }) {
  const { rows: [renewal] } = await db.query(
    'SELECT * FROM renewals WHERE id = $1 AND tenant_id = $2 AND is_deleted = false', [id, user.tenantId]);
  if (!renewal || !isRecordVisibleToUser(renewal, user, tenant)) {
    throw new ToolScopeError(`"${tool}" cannot access that renewal.`);
  }
  return renewal;
}

async function loadAnomaly(id, { user, tenant, db }) {
  const { rows: [anomaly] } = await db.query(`SELECT a.*, r.department_id, r.owner, r.sales_email
    FROM renewal_anomalies a JOIN renewals r ON r.id = a.renewal_id
    WHERE a.id = $1 AND a.tenant_id = $2 AND r.tenant_id = $2 AND r.is_deleted = false`, [id, user.tenantId]);
  if (!anomaly || !isRecordVisibleToUser(anomaly, user, tenant)
    || (!canViewCostAndMargin(user, tenant) && financeAnomalyTypes.includes(anomaly.type))) {
    throw new ToolScopeError('This anomaly is unavailable for your account.');
  }
  return anomaly;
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
export const EMAIL_SCENARIOS = Object.freeze(['standard_checkin', 'payment_overdue', 'about_to_expire', 'lapsed_winback', 'thank_you_renewed']);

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

const id = z.int().positive();
const amount = z.union([z.number(), z.string().regex(/^-?\d+(?:\.\d+)?$/)]);
const citations = z.array(z.object({ table: z.string(), id }));
const record = z.looseObject({ id });
const rowResult = z.object({ rows: z.array(record), citation: citations });
const writeResult = z.object({
  ok: z.literal(true), before: z.record(z.string(), z.unknown()).nullable(),
  after: z.record(z.string(), z.unknown()), entityTable: z.string(), entityId: id, citation: citations,
});
const toolDefinitions = {
  // ── read tools ──────────────────────────────────────────────────────────────────────────────────────
  summarize_renewals: {
    output: z.object({ open: z.int(), at_risk: z.int(), due_soon: z.int() }),
    risk: 'read', description: 'Count open, high-risk and upcoming renewals in scope.',
    args: {},
    preconditions: () => true, effects: (state) => state,
    async run(_args, { user, tenant, db }) {
      const { clause, params } = buildScopeClause(user, 1, 'r', tenant);
      const { rows: [stats] } = await db.query(`SELECT COUNT(*)::int AS open,
          COUNT(*) FILTER (WHERE k.tier IN ('high', 'critical'))::int AS at_risk,
          COUNT(*) FILTER (WHERE r.renewal_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 30)::int AS due_soon
        FROM renewals r LEFT JOIN renewal_risk k ON k.renewal_id = r.id AND k.tenant_id = r.tenant_id
        WHERE r.is_deleted = false
          AND r.renewal_confirmation NOT IN ('renewed','lost','cancelled','service_discontinued')${clause}`, params);
      return stats;
    },
  },
  summarize_unpaid_invoices: {
    output: z.object({ unpaid: z.int(), outstanding: amount }),
    finance: true,
    risk: 'read', description: 'Count unpaid invoices and total outstanding balance in scope.',
    args: {},
    preconditions: () => true, effects: (state) => state,
    async run(_args, { user, tenant, db }) {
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
    output: rowResult,
    risk: 'read', description: 'Find individual renewals by client name or risk tier.',
    args: { q: { type: 'string', max: 120 }, tier: { type: 'enum', values: ['critical', 'high', 'medium', 'low'] }, limit: { type: 'int', default: 20, max: 50 } },
    preconditions: () => true, effects: (s) => ({ ...s, hasSearchResults: true }),
    async run({ q, tier, limit }, ctx) {
      const { db } = ctx;
      const sc = buildScopeClause(ctx.user, 1, 'r', ctx.tenant);
      const params = [...sc.params]; let where = `r.is_deleted = false${sc.clause}`;
      if (q) { params.push(`%${q}%`); where += ` AND r.client_name ILIKE $${params.length}`; }
      if (tier) { params.push(tier); where += ` AND k.tier = $${params.length}`; }
      const { rows } = await db.query(`SELECT r.id, r.unique_id, r.client_name, r.service, r.renewal_date, r.value, k.tier, k.score
        FROM renewals r LEFT JOIN renewal_risk k ON k.renewal_id = r.id AND k.tenant_id = r.tenant_id WHERE ${where} ORDER BY r.renewal_date LIMIT ${limit}`, params);
      return { rows, citation: rows.map((r) => ({ table: 'renewals', id: r.id })) };
    },
  },
  get_renewal: {
    output: z.object({ renewal: record, contentFlagged: z.boolean(), citation: citations }),
    risk: 'read', description: 'Full detail for one renewal, with a sanitised view of its notes.',
    args: { id: { type: 'int', required: true } },
    preconditions: () => true, effects: (s) => ({ ...s, renewalLoaded: true }),
    async run({ id }, ctx) {
      const r = await loadRenewal('get_renewal', { id }, ctx);
      const { fields, flagged } = sanitizeContext({ description: r.description, follow_up_remarks: r.follow_up_remarks });
      return { renewal: { ...withoutRestrictedFinance(r, ctx.user, ctx.tenant), ...fields }, contentFlagged: flagged, citation: [{ table: 'renewals', id: r.id }] };
    },
  },
  renewal_risk: {
    output: z.union([z.object({ known: z.literal(false) }), z.object({ score: z.int(), tier: z.string(), summary: z.string().nullable(), factors: z.array(z.record(z.string(), z.unknown())), citation: citations })]),
    risk: 'read', description: 'Current risk score and explanation for a renewal.',
    args: { id: { type: 'int', required: true } },
    preconditions: (s) => s.renewalLoaded === true, effects: (s) => ({ ...s, riskKnown: true }),
    async run({ id }, ctx) {
      const { db } = ctx;
      await loadRenewal('renewal_risk', { id }, ctx);
      const { rows } = await db.query('SELECT score, tier, summary, factors FROM renewal_risk WHERE renewal_id = $1 AND tenant_id = $2', [id, ctx.user.tenantId]);
      if (!rows[0]) return { known: false };
      const risk = rows[0];
      const details = canViewCostAndMargin(ctx.user, ctx.tenant) ? risk : {
        score: risk.score, tier: risk.tier, summary: 'Risk tier is based on the renewal’s monitored signals.',
        factors: risk.factors.filter((factor) => factor.key !== 'payment'),
      };
      return { ...details, citation: [{ table: 'renewal_risk', id }] };
    },
  },
  list_anomalies: {
    output: rowResult,
    risk: 'read', description: 'Open anomalies for a renewal, or across everything in scope.',
    args: { id: { type: 'int' }, severity: { type: 'enum', values: ['critical', 'high', 'medium', 'low'] } },
    preconditions: () => true, effects: (s) => ({ ...s, anomaliesKnown: true }),
    async run({ id, severity }, ctx) {
      const { db } = ctx;
      const sc = buildScopeClause(ctx.user, 1, 'r', ctx.tenant);
      const params = [...sc.params]; let where = `r.is_deleted = false AND a.status IN ('open','needs_review')${sc.clause}`;
      if (id) { params.push(parseInt(id, 10)); where += ` AND a.renewal_id = $${params.length}`; }
      if (severity) { params.push(severity); where += ` AND a.severity = $${params.length}`; }
      if (!canViewCostAndMargin(ctx.user, ctx.tenant)) {
        params.push(financeAnomalyTypes);
        where += ` AND a.type <> ALL($${params.length}::text[])`;
      }
      const { rows } = await db.query(`SELECT a.id, a.renewal_id, a.type, a.severity, a.title, a.recommendation, r.client_name, r.unique_id
        FROM renewal_anomalies a JOIN renewals r ON r.id = a.renewal_id AND r.tenant_id = a.tenant_id WHERE ${where} ORDER BY a.detected_at DESC LIMIT 25`, params);
      return { rows, citation: rows.map((a) => ({ table: 'renewal_anomalies', id: a.id })) };
    },
  },
  suggest_next_actions: {
    output: rowResult,
    risk: 'read', description: 'The pending next-best-action for a renewal, or the top few across scope.',
    args: { id: { type: 'int' } },
    preconditions: () => true, effects: (s) => ({ ...s, actionsKnown: true }),
    async run({ id }, ctx) {
      const { db } = ctx;
      const sc = buildScopeClause(ctx.user, 1, 'r', ctx.tenant);
      const params = [...sc.params]; let where = `r.is_deleted = false AND a.status = 'pending'${sc.clause}`;
      if (id) { params.push(parseInt(id, 10)); where += ` AND a.renewal_id = $${params.length}`; }
      const finance = canViewCostAndMargin(ctx.user, ctx.tenant);
      if (!finance) where += " AND a.action_type NOT IN ('collect_payment', 'raise_invoice')";
      const reason = finance ? 'a.reason' : "CASE WHEN a.action_type IN ('review_anomaly', 'urgent_call') THEN NULL ELSE a.reason END AS reason";
      const title = finance ? 'a.title' : "CASE WHEN a.action_type = 'review_anomaly' THEN 'Review the flagged anomaly' ELSE a.title END AS title";
      const { rows } = await db.query(`SELECT a.id, a.renewal_id, ${title}, ${reason}, a.priority, a.due_date, a.owner_name, r.client_name
        FROM renewal_actions a JOIN renewals r ON r.id = a.renewal_id AND r.tenant_id = a.tenant_id WHERE ${where} ORDER BY CASE a.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 ELSE 2 END LIMIT 10`, params);
      return { rows, citation: rows.map((a) => ({ table: 'renewal_actions', id: a.id })) };
    },
  },
  list_overdue_payments: {
    output: rowResult,
    finance: true,
    risk: 'read', description: 'Renewals with an invoice outstanding for value > threshold.',
    args: { minValue: { type: 'number', default: 0 } },
    preconditions: () => true, effects: (s) => ({ ...s, paymentsKnown: true }),
    async run({ minValue }, ctx) {
      const { db } = ctx;
      const sc = buildScopeClause(ctx.user, 1, 'r', ctx.tenant);
      const { rows } = await db.query(`SELECT r.id, r.unique_id, r.client_name, r.invoice_value, r.payment_amount, r.invoice_sent_date
        FROM renewals r WHERE r.is_deleted = false AND r.invoice_status = 'Sent' AND COALESCE(r.payment_status,'No') <> 'Yes'
          AND COALESCE(r.invoice_value,0) - COALESCE(r.payment_amount,0) > $${sc.params.length + 1}${sc.clause} ORDER BY r.invoice_sent_date LIMIT 25`, [...sc.params, minValue]);
      return { rows: rows.map((r) => ({ ...r, outstanding: money(Number(r.invoice_value || 0) - Number(r.payment_amount || 0)) })), citation: rows.map((r) => ({ table: 'renewals', id: r.id })) };
    },
  },

  // ── write tools (reversible, 24h undo, need confirm) ───────────────────────────────────────────────────
  schedule_followup: {
    output: writeResult,
    risk: 'write_reversible', description: 'Postpone a renewal\'s pending action to a new due date.',
    args: { renewalId: { type: 'int', required: true }, dueDate: { type: 'string', required: true, max: 10, format: 'date' } },
    scopeArg: { field: 'renewalId', table: 'renewals' },
    preconditions: (s) => s.renewalLoaded === true, effects: (s) => ({ ...s, followupScheduled: true }),
    async run({ renewalId, dueDate }, ctx) {
      const { db } = ctx;
      await loadRenewal('schedule_followup', { id: renewalId }, ctx);
      const { rows: [before] } = await db.query(`SELECT id, due_date FROM renewal_actions WHERE renewal_id = $1 AND tenant_id = $2 AND status = 'pending' ORDER BY id DESC LIMIT 1`, [renewalId, ctx.user.tenantId]);
      if (!before) throw new ToolInputError('There is no pending action on this renewal to reschedule.');
      await db.query('UPDATE renewal_actions SET due_date = $2, updated_at = NOW() WHERE id = $1', [before.id, dueDate]);
      return { ok: true, before: { due_date: before.due_date }, after: { due_date: dueDate }, entityTable: 'renewal_actions', entityId: before.id, citation: [{ table: 'renewal_actions', id: before.id }] };
    },
  },
  add_note: {
    output: writeResult,
    risk: 'write_reversible', description: 'Add a note to a renewal\'s history (does not change any field).',
    args: { renewalId: { type: 'int', required: true }, note: { type: 'string', required: true, max: 2000 } },
    scopeArg: { field: 'renewalId', table: 'renewals' },
    preconditions: (s) => s.renewalLoaded === true, effects: (s) => ({ ...s, noteAdded: true }),
    async run({ renewalId, note }, ctx) {
      const { db } = ctx;
      await loadRenewal('add_note', { id: renewalId }, ctx);
      const { rows: [row] } = await db.query(`INSERT INTO renewal_history (renewal_id, action, new_data, performed_by) VALUES ($1,'agent_note',$2,$3) RETURNING id`,
        [renewalId, JSON.stringify({ note, actor: 'agent_on_behalf_of_user' }), ctx.user.id]);
      return { ok: true, before: null, after: { note }, entityTable: 'renewal_history', entityId: row.id, citation: [{ table: 'renewal_history', id: row.id }] };
    },
  },
  dismiss_anomaly: {
    output: writeResult,
    risk: 'write_reversible', description: 'Mark an anomaly reviewed (approved / action taken).',
    args: { anomalyId: { type: 'int', required: true }, status: { type: 'enum', required: true, values: ['approved', 'action_taken', 'needs_review'] }, notes: { type: 'string', max: 500 } },
    scopeArg: { field: 'anomalyId', table: 'renewal_anomalies' },
    preconditions: (s) => s.anomaliesKnown === true, effects: (s) => ({ ...s, anomalyDismissed: true }),
    async run({ anomalyId, status, notes }, ctx) {
      const { db } = ctx;
      const a = await loadAnomaly(anomalyId, ctx);
      if (a.severity === 'critical' && status === 'approved' && !isAdminLike(ctx.user.role)) throw new ToolScopeError('A critical anomaly can only be approved by an admin.');
      await db.query('UPDATE renewal_anomalies SET status = $2, notes = COALESCE($3, notes), reviewed_by = $4, reviewed_at = NOW() WHERE id = $1', [anomalyId, status, notes || null, ctx.user.id]);
      return { ok: true, before: { status: a.status }, after: { status }, entityTable: 'renewal_anomalies', entityId: anomalyId, citation: [{ table: 'renewal_anomalies', id: anomalyId }] };
    },
  },

  // ── external tools (always require per-use approval, never auto-sent) ─────────────────────────────────
  draft_client_email: {
    output: z.object({ draft: z.object({ to: z.string().nullable(), subject: z.string(), body: z.string() }), scenario: z.enum(EMAIL_SCENARIOS), generatedByAI: z.boolean(), citation: citations }),
    risk: 'external_send', description: 'Draft (not send) a scenario-appropriate follow-up email to a renewal\'s client.',
    args: {
      renewalId: { type: 'int', required: true },
      tone: { type: 'enum', values: ['neutral', 'urgent', 'friendly'], default: 'neutral' },
      scenario: { type: 'enum', values: EMAIL_SCENARIOS },
    },
    scopeArg: { field: 'renewalId', table: 'renewals' },
    preconditions: (s) => s.renewalLoaded === true, effects: (s) => ({ ...s, draftReady: true }),
    async run({ renewalId, tone, scenario: scenarioArg }, ctx) {
      const r = await loadRenewal('draft_client_email', { id: renewalId }, ctx);
      return buildEmailDraft(withoutRestrictedFinance(r, ctx.user, ctx.tenant), { tone, scenario: scenarioArg });
    },
  },
};

function inputSchema(args) {
  const properties = Object.fromEntries(Object.entries(args).map(([field, spec]) => {
    const schema = spec.type === 'enum' ? { type: 'string', enum: spec.values }
      : spec.type === 'int' ? { type: 'integer', minimum: 1, maximum: spec.max ?? 2147483647 }
        : { type: spec.type };
    if (spec.type === 'string' && spec.max) schema.maxLength = spec.max;
    if (spec.format) schema.format = spec.format;
    if (spec.default !== undefined) schema.default = spec.default;
    return [field, schema];
  }));
  return {
    type: 'object', properties, additionalProperties: false,
    required: Object.keys(args).filter((field) => args[field].required),
  };
}

export const TOOLS = Object.freeze(Object.assign(Object.create(null), Object.fromEntries(
  Object.entries(toolDefinitions).map(([name, { run, output, ...definition }]) => {
    const { args, finance, risk, description } = definition;
    const descriptor = {
      name, risk, description, args, provider: 'native', availability: 'available',
      permissions: finance ? ['tenant', 'finance'] : ['tenant'],
      approval: risk === 'read' ? 'none' : risk === 'external_send' ? 'administrator' : 'required',
      ...(name === 'draft_client_email' ? { timeoutMs: 40000, timeoutScope: 'model_request' } : {}),
      retry: false, inputSchema: inputSchema(args), outputSchema: z.toJSONSchema(output, { io: 'input' }),
    };
    return [name, Object.freeze({
      ...definition,
      descriptor,
      async run(rawArgs, ctx) {
        const validated = validateToolInput(name, rawArgs, ctx);
        const result = await run(validated, { ...ctx, db: ctx.db ?? db });
        if (!output.safeParse(result).success) throw new Error(`Tool "${name}" returned an invalid result.`);
        return result;
      },
    })];
  }),
)));

export function validateToolInput(name, rawArgs, { user, tenant } = {}) {
  const tool = TOOLS[name];
  if (!tool) throw new ToolInputError('Unknown tool.');
  requireAvailable(tool, user, tenant);
  const args = validate(tool.args, rawArgs);
  if (name === 'draft_client_email' && args.scenario === 'payment_overdue' && !canViewCostAndMargin(user, tenant)) {
    throw new ToolScopeError('Payment drafts require invoice access.');
  }
  return args;
}

/** Validate requests both when queued and when records may have changed before approval. */
export async function assertToolScope(toolName, rawArgs, ctx) {
  const args = validateToolInput(toolName, rawArgs, ctx);
  const scope = TOOLS[toolName].scopeArg;
  const toolCtx = { ...ctx, db: ctx.db ?? db };
  if (scope?.table === 'renewals') await loadRenewal(toolName, { id: args[scope.field] }, toolCtx);
  if (scope?.table === 'renewal_anomalies') await loadAnomaly(args[scope.field], toolCtx);
  return args;
}

export function listToolsForRole(user, tenant) {
  return Object.values(TOOLS)
    .filter((tool) => canUse(tool, user, tenant))
    .map(({ descriptor }) => structuredClone(descriptor));
}
