import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { ask } from '../server/services/nlq/engine.js';
import { runPortfolioBriefing, PORTFOLIO_BRIEFING_PATTERN } from '../server/agent/portfolioBriefing.js';
import { listUserDots, runDueDots, setDotStatus } from '../server/agent/dotEngine.js';
import { getRemiProfile, saveRemiProfile, validateRemiProfile } from '../server/services/remiProfile.js';
import { TOOLS, ToolScopeError } from '../server/agent/tools/registry.js';

const tenantId = '6e71eb4f-409a-4efd-b820-e0ea3bdfa7f8';
const taskId = '6c6c52f3-f2b0-4177-b925-3d58a95aad82';
const departmentAdmin = { id: 41, tenantId, role: 'dept_admin', departmentId: 2 };

function mockQueries(t, query) {
  t.mock.method(pg.Pool.prototype, 'connect', async () => ({
    release() {},
    query: (sql, params) => /^(SELECT set_config\(|SET ROLE |RESET ROLE;)/.test(sql)
      ? { rows: [] }
      : query(sql, params),
  }));
}

test('portfolio briefing delegates scoped reads and keeps the chat context', async (t) => {
  const reads = new Set();
  mockQueries(t, (sql, params) => {
    assert.match(sql, /r\.tenant_id = \$1 AND r\.department_id = \$2/);
    assert.deepEqual(params, [tenantId, 2]);
    if (sql.includes('AS due_soon')) {
      reads.add('renewal');
      return { rows: [{ open: 5, at_risk: 2, due_soon: 1 }] };
    }
    assert.match(sql, /AS outstanding/);
    reads.add('finance');
    return { rows: [{ unpaid: 1, outstanding: '12500' }] };
  });
  const context = { client: { id: 3, name: 'Acme' } };
  const result = await ask('Give me a briefing on renewals and unpaid invoices', departmentAdmin, {}, context);
  assert.equal(result.intent, 'portfolio_briefing');
  assert.equal(result.context, context);
  assert.deepEqual(reads, new Set(['renewal', 'finance']));
  assert.deepEqual(result.table.rows.at(-1), ['Finance', 'Outstanding balance', '₹12,500']);
  assert.equal(PORTFOLIO_BRIEFING_PATTERN.test('Send a portfolio briefing to the client'), false);
});

test('finance visibility is enforced by both the orchestrator and the tool', async (t) => {
  const user = { id: 52, tenantId, role: 'user', fullName: 'Demo', email: 'demo@example.test' };
  mockQueries(t, (sql, params) => {
    assert.match(sql, /AS due_soon/);
    assert.match(sql, /LOWER\(r\.sales_email\)/);
    assert.deepEqual(params, [tenantId, user.fullName, user.email]);
    return { rows: [{ open: 1, at_risk: 0, due_soon: 1 }] };
  });
  const result = await runPortfolioBriefing(user, { allow_user_view_cost: false });
  assert.deepEqual(result.table.rows.at(-1), ['Finance', 'Invoice figures', 'Restricted for your account']);
  await assert.rejects(TOOLS.summarize_unpaid_invoices.run({}, { user, tenant: {} }), ToolScopeError);
});

test('an unavailable report preserves results from the other agent', async (t) => {
  t.mock.method(console, 'error', () => {});
  mockQueries(t, (sql) => {
    if (sql.includes('AS outstanding')) throw new Error('Temporary database failure');
    return { rows: [{ open: 1, at_risk: 0, due_soon: 1 }] };
  });
  const result = await runPortfolioBriefing(departmentAdmin, {});
  assert.deepEqual(result.table.rows[0], ['Renewal', 'Open renewals', 1]);
  assert.deepEqual(result.table.rows.at(-1), ['Finance', 'Report', 'Unavailable']);
});

test('profile validation normalizes defaults and rejects invalid names and time zones', () => {
  assert.deepEqual(validateRemiProfile({ displayName: '  ', timeZone: '' }), { displayName: 'Remi', timeZone: null });
  assert.deepEqual(validateRemiProfile({ displayName: ' Nova ', timeZone: 'Asia/Kolkata' }), { displayName: 'Nova', timeZone: 'Asia/Kolkata' });
  assert.throws(() => validateRemiProfile({ displayName: 'A\nB', timeZone: '' }), /assistant name/);
  assert.throws(() => validateRemiProfile({ displayName: 'Nova', timeZone: '+05:30' }), /valid time zone/);
});

test('profile reads and writes are keyed to the authenticated tenant and user', async (t) => {
  const profile = { displayName: 'Nova', timeZone: 'Asia/Kolkata' };
  mockQueries(t, (sql, params) => {
    if (sql.startsWith('SELECT')) {
      assert.match(sql, /WHERE tenant_id = \$1 AND user_id = \$2/);
      assert.deepEqual(params, [tenantId, 41]);
      return { rows: [] };
    }
    assert.match(sql, /ON CONFLICT \(tenant_id, user_id\)/);
    assert.deepEqual(params, [tenantId, 41, profile.displayName, profile.timeZone]);
    return { rows: [profile] };
  });
  assert.deepEqual(await getRemiProfile(departmentAdmin), { displayName: 'Remi', timeZone: null });
  assert.deepEqual(await saveRemiProfile(departmentAdmin, profile), profile);
});

test('task lists and status updates are owner-scoped and reject stale state', async (t) => {
  mockQueries(t, (sql, params) => {
    if (sql.includes('ORDER BY created_at')) {
      assert.match(sql, /tenant_id = \$1 AND created_by = \$2/);
      assert.deepEqual(params, [tenantId, 41, 50]);
      return { rows: [{ id: taskId }] };
    }
    assert.match(sql, /tenant_id = \$1 AND id = \$2 AND created_by = \$3/);
    if (sql.startsWith('UPDATE')) {
      assert.match(sql, /status = \$6/);
      assert.deepEqual(params, [tenantId, taskId, 41, 'paused', null, 'active']);
      return { rows: [] };
    }
    return { rowCount: 1 };
  });
  assert.deepEqual(await listUserDots(tenantId, 41, 50), [{ id: taskId }]);
  await assert.rejects(setDotStatus(tenantId, taskId, 41, 'paused', null, 'active'), { status: 409 });
});

test('the scheduler reads with the current owner scope and skips restricted invoice figures', async (t) => {
  const owner = { id: 41, tenantId, role: 'user', fullName: 'Demo', email: 'demo@example.test', user_visibility: 'assigned_only', allow_user_view_cost: false };
  let checkedRenewals = false;
  mockQueries(t, (sql, params) => {
    if (sql.startsWith('SELECT DISTINCT tenant_id')) return { rows: [{ tenant_id: tenantId }] };
    if (sql.startsWith('SELECT * FROM agent_dots')) return { rows: [{
      id: taskId, tenant_id: tenantId, created_by: owner.id,
      monitoring_scope: { watch: 'both' }, standards: { minPct: 90 },
    }] };
    if (sql.includes('FROM users u JOIN tenants')) {
      assert.deepEqual(params, [tenantId, owner.id]);
      return { rows: [owner] };
    }
    if (sql.includes('AS won')) {
      checkedRenewals = true;
      assert.match(sql, /r\.tenant_id = \$1 AND \(LOWER\(r\.owner\)/);
      assert.deepEqual(params, [tenantId, owner.fullName, owner.email]);
      return { rows: [{ won: 10, lost: 0 }] };
    }
    assert.match(sql, /SET last_heartbeat_at/);
    assert.match(params[2], /Invoice monitoring requires access/);
    return { rows: [] };
  });
  assert.equal(await runDueDots(), 1);
  assert.equal(checkedRenewals, true);
});
