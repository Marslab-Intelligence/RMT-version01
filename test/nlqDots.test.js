import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import db from '../server/db.js';
import { ensureTestDb } from './setupTestDb.js';
import { decideDotStep, listPendingDotSteps } from '../server/agent/dotEngine.js';
import { ask } from '../server/services/nlq/engine.js';

let tenant, user, renewal;

before(async () => {
  await ensureTestDb();

  const { rows: [t] } = await db.query(`
    INSERT INTO tenants (slug, company_name, legal_name, country, timezone, currency, id_prefix, status, user_visibility, allow_user_view_cost)
    VALUES ('nlq-dots-tenant', 'Dots QA Co', 'Dots QA Co Ltd', 'India', 'Asia/Kolkata', 'INR', 'DOTQA', 'active', 'service', TRUE)
    ON CONFLICT (slug) DO UPDATE SET status = 'active'
    RETURNING id, slug, allow_user_view_cost
  `);
  tenant = t;

  await db.query('DELETE FROM agent_write_log WHERE tenant_id = $1', [tenant.id]);
  await db.query('DELETE FROM agent_dot_steps WHERE tenant_id = $1', [tenant.id]);
  await db.query('DELETE FROM agent_dots WHERE tenant_id = $1', [tenant.id]);
  await db.query('DELETE FROM renewal_history WHERE renewal_id IN (SELECT id FROM renewals WHERE tenant_id = $1)', [tenant.id]);
  await db.query('DELETE FROM renewals WHERE tenant_id = $1', [tenant.id]);

  const { rows: [u] } = await db.query(`
    INSERT INTO users (tenant_id, username, email, password, full_name, role, is_active)
    VALUES ($1, 'dotqa_admin', 'admin@dotqa.local', 'x', 'Dots QA Admin', 'super_admin', TRUE)
    ON CONFLICT (tenant_id, email) DO UPDATE SET is_active = TRUE
    RETURNING id, email, role, tenant_id
  `, [tenant.id]);
  user = { id: u.id, role: u.role, tenantId: tenant.id };

  const { rows: [r] } = await db.query(`
    INSERT INTO renewals (tenant_id, unique_id, client_name, service, renewal_date, value, owner, client_email, sales_email, status)
    VALUES ($1, 'DOTQA-1', 'Acme QA', 'Cloud', CURRENT_DATE + INTERVAL '30 days', 50000.00, 'Dots QA Admin', 'billing@acmeqa.com', 'admin@dotqa.local', 'Active')
    RETURNING id, unique_id, client_name
  `, [tenant.id]);
  renewal = r;
});

test('ask RMT: "watch overdue payments" creates a standing Dot with an understood threshold', async () => {
  const r = await ask('watch overdue payments above ₹5 lakh', user, tenant);
  assert.equal(r.intent, 'create_dot');
  assert.ok(r.dot.understood);
  assert.equal(r.dot.status, 'active');
  const { rows } = await db.query('SELECT * FROM agent_dots WHERE id = $1', [r.dot.id]);
  assert.equal(rows[0].standards.minOverdueValue, 500000);
});

test('ask RMT: "what dots do I have" lists the created dot', async () => {
  const r = await ask('what dots do I have', user, tenant);
  assert.equal(r.intent, 'list_dots');
  assert.ok(r.dots.some((d) => /overdue payments/i.test(d.title)));
});

test('ask RMT: pausing a dot by fuzzy title match updates its status', async () => {
  const r = await ask('pause the overdue payments dot', user, tenant);
  assert.equal(r.intent, 'dot_control');
  assert.equal(r.dot.status, 'paused');

  const resumed = await ask('resume the overdue payments dot', user, tenant);
  assert.equal(resumed.dot.status, 'active');
});

test('ask RMT: an unparseable goal is saved honestly as not-understood, with no action taken', async () => {
  const r = await ask('just keep an eye on things generally for me please', user, tenant);
  assert.equal(r.intent, 'create_dot');
  assert.equal(r.dot.understood, false);
  assert.match(r.answer, /stay visible without acting/);
});

test('ask RMT: approve/reject a pending step runs (or discards) the exact same tool the API would', async () => {
  const { rows: [step] } = await db.query(
    `INSERT INTO agent_dot_steps (tenant_id, dot_id, step_index, tool, args, risk, status, explanation)
     VALUES ($1, NULL, 0, 'add_note', $2, 'write_reversible', 'pending', 'test note')
     RETURNING id`,
    [tenant.id, JSON.stringify({ renewalId: renewal.id, note: 'Dots test note' })]);

  const pending = await ask('what needs my approval', user, tenant);
  assert.equal(pending.intent, 'pending_approvals');
  assert.ok(pending.pendingSteps.some((s) => s.id === step.id));

  const approved = await ask(`approve step ${step.id}`, user, tenant);
  assert.equal(approved.intent, 'approve_step');
  assert.ok(approved.result.ok);
  const { rows: [afterApprove] } = await db.query('SELECT status FROM agent_dot_steps WHERE id = $1', [step.id]);
  assert.equal(afterApprove.status, 'done');
  const { rows: history } = await db.query(`SELECT * FROM renewal_history WHERE renewal_id = $1 AND action = 'agent_note'`, [renewal.id]);
  assert.ok(history.length >= 1);

  const { rows: [step2] } = await db.query(
    `INSERT INTO agent_dot_steps (tenant_id, dot_id, step_index, tool, args, risk, status, explanation)
     VALUES ($1, NULL, 0, 'add_note', $2, 'write_reversible', 'pending', 'test note 2')
     RETURNING id`,
    [tenant.id, JSON.stringify({ renewalId: renewal.id, note: 'Dots test note 2' })]);
  const rejected = await ask(`reject step ${step2.id}`, user, tenant);
  assert.equal(rejected.intent, 'reject_step');
  const { rows: [afterReject] } = await db.query('SELECT status FROM agent_dot_steps WHERE id = $1', [step2.id]);
  assert.equal(afterReject.status, 'rejected');
});

test('ask RMT: approving an already-decided step is reported clearly, not silently re-run', async () => {
  const { rows: [step] } = await db.query(
    `INSERT INTO agent_dot_steps (tenant_id, dot_id, step_index, tool, args, risk, status, explanation, decided_at, decided_by)
     VALUES ($1, NULL, 0, 'add_note', $2, 'write_reversible', 'done', 'already handled', NOW(), $3)
     RETURNING id`,
    [tenant.id, JSON.stringify({ renewalId: renewal.id, note: 'x' }), user.id]);
  const r = await ask(`approve step ${step.id}`, user, tenant);
  assert.match(r.answer, /already done/);
});

test('approval scope blocks cached drafts and concurrent decisions write once', async () => {
  const { rows: [note, draft] } = await db.query(
    `INSERT INTO agent_dot_steps (tenant_id, step_index, tool, args, risk, status, result)
     VALUES ($1, 0, 'add_note', $2, 'write_reversible', 'pending', NULL),
       ($1, 0, 'draft_client_email', $3, 'external_send', 'pending', $4)
     RETURNING id`, [tenant.id, { renewalId: renewal.id, note: 'Concurrent registry check' },
      { renewalId: renewal.id }, { preview: true, draft: { subject: 'Private preview', body: 'Private body' } }]);
  const reviewer = { ...user, role: 'dept_admin', departmentId: -1 };
  const denied = await ask(`approve step ${draft.id}`, reviewer, tenant);
  assert.match(denied.answer, /cannot access/);
  assert.ok(!(await listPendingDotSteps({ user: reviewer, tenant })).some((step) => step.id === draft.id));

  const outcomes = await Promise.allSettled([
    decideDotStep(note.id, 'approve', { user, tenant }),
    decideDotStep(note.id, 'approve', { user, tenant }),
  ]);
  assert.equal(outcomes.filter((outcome) => outcome.status === 'fulfilled').length, 1);
  assert.equal(outcomes.find((outcome) => outcome.status === 'rejected').reason.status, 409);
  const log = await db.query('SELECT id FROM agent_write_log WHERE step_id = $1', [note.id]);
  assert.equal(log.rowCount, 1);
});

test('chat discovery renders live tool descriptions for the signed-in role', async () => {
  const response = await ask('What tools can you use?', { ...user, role: 'ceo' }, tenant);
  assert.equal(response.intent, 'tool_discovery');
  assert.ok(response.table.rows.some(([tool]) => tool === 'summarize unpaid invoices'));
  assert.ok(response.table.rows.every((row) => row[2] === 'None'));
});
