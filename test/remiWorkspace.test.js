import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { ask, askForReport } from '../server/services/nlq/engine.js';
import { runPortfolioBriefing, PORTFOLIO_BRIEFING_PATTERN } from '../server/agent/portfolioBriefing.js';
import { listUserDots, runDueDots, setDotStatus } from '../server/agent/dotEngine.js';
import { getRemiProfile, saveRemiProfile, validateRemiProfile } from '../server/services/remiProfile.js';
import { TOOLS, ToolScopeError } from '../server/agent/tools/registry.js';
import { DAILY_DRILLDOWNS, remiVisualSchema } from '../server/services/nlq/visuals.js';
import ExcelJS from 'exceljs';
import { createRemiArtifact, findRemiExportSource, getRemiArtifactFile, readRemiExportSource } from '../src/lib/remiExport.js';
import { REMI_EXPORT_FORMATS, readRemiExportRequest } from '../src/lib/remiExportRequest.js';
import { findRmtGuide } from '../server/services/nlq/rmtGuide.js';
import { planRemiReports } from '../server/services/nlq/reportPlan.js';

const tenantId = '6e71eb4f-409a-4efd-b820-e0ea3bdfa7f8';
const taskId = '6c6c52f3-f2b0-4177-b925-3d58a95aad82';
const departmentAdmin = { id: 41, tenantId, role: 'dept_admin', departmentId: 2 };

test('manual-grounded app questions work without database or model calls', async () => {
  for (const [question, expected] of [
    ['How do I use a compact layout for renewal rows?', /Compact View/],
    ['Where do I check the delivery log for a renewal reminder?', /Email Logs/],
    ['How can I recover an accidentally deleted renewal?', /Recovery Center/],
    ['Where do I fix an unmatched invoice?', /Finance & Accounting/],
    ['How can I preview the quotation before sending?', /Live Client Document/],
    ['Where could I see the email exactly as the customer would receive it?', /Live Client Document/],
    ['New contract entry kaise karu?', /Add Renewal/],
    ['How do I roll a contract into the next cycle?', /new renewal date/],
  ]) {
    const result = await ask(question, departmentAdmin, {}, {});
    assert.equal(result.intent, 'rmt_guide');
    assert.match(result.answer, expected);
  }
  for (const question of ['How many renewals are overdue?', 'Which reminders were delivered?', 'Restore renewal RMT-1200', 'Show unpaid invoices']) {
    assert.equal(findRmtGuide(question), null);
  }
});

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

test('daily report requests return a scoped snapshot on the first message', async (t) => {
  mockQueries(t, (sql, params) => {
    if (sql.includes('FROM agent_dot_steps')) {
      assert.deepEqual(params, [tenantId]);
      return { rows: [{ count: 0 }] };
    }
    assert.match(sql, /r\.tenant_id = \$1 AND r\.department_id = \$2/);
    assert.deepEqual(params, [tenantId, 2]);
    if (sql.includes('AS due_today_count')) {
      return { rows: [{
        today: '04/12/2026', due_today_count: 1, due_today_value: 8000,
        open_count: 5, open_value: 200000, at_risk_count: 2, at_risk_value: 12000,
        due_30_count: 3, lapsed_count: 1,
      }] };
    }
    if (sql.includes('FROM renewal_anomalies')) return { rows: [{ count: 4 }] };
    assert.match(sql, /AS outstanding/);
    return { rows: [{ unpaid: 1, outstanding: '12500' }] };
  });

  for (const question of ['i want my todays report', 'Show me today’s renewal report', 'Daily report', 'Can I get my report for today?', 'Show my dashboard', 'dashb oard']) {
    const result = await ask(question, departmentAdmin, {}, {});
    assert.equal(result.handled, true);
    assert.equal(result.intent, 'daily_report');
    assert.match(result.answer, /daily renewal snapshot for 04\/12\/2026/);
    assert.match(result.answer, /Due today\*\*: 1 item \(₹8,000\)/);
    assert.match(result.answer, /Unpaid invoices\*\*: 1 item \(₹12,500 outstanding\)/);
    assert.equal(remiVisualSchema.parse(result.visual).kind, 'daily_dashboard');
    assert.deepEqual(result.visual.metrics.risk, { count: 2, amount: { value: 12000, label: '₹12,000' } });
    assert.deepEqual(result.visual.metrics.unpaid, { count: 1, amount: { value: 12500, label: '₹12,500' } });
    assert.equal(remiVisualSchema.safeParse({ ...result.visual, component: '<script />' }).success, false);
  }
});

test('daily report omits invoice figures when finances are restricted', async (t) => {
  const user = { id: 52, tenantId, role: 'user', fullName: 'Demo', email: 'demo@example.test' };
  mockQueries(t, (sql, params) => {
    if (sql.includes('FROM agent_dot_steps')) return { rows: [{ count: 0 }] };
    assert.match(sql, /LOWER\(r\.sales_email\)/);
    assert.deepEqual(params, [tenantId, user.fullName, user.email]);
    if (sql.includes('FROM renewal_anomalies')) return { rows: [{ count: 0 }] };
    assert.match(sql, /AS due_today_count/);
    return { rows: [{
      today: '04/12/2026', due_today_count: 0, due_today_value: 0,
      open_count: 0, open_value: 0, at_risk_count: 0, at_risk_value: 0,
      due_30_count: 0, lapsed_count: 0,
    }] };
  });
  const result = await ask('i want my todays report', user, { allow_user_view_cost: false });
  assert.equal(result.intent, 'daily_report');
  assert.match(result.answer, /Due today\*\*: 0 items \(₹0\)/);
  assert.doesNotMatch(result.answer, /invoice/i);
  assert.equal(result.visual.metrics.unpaid, undefined);
  assert.deepEqual(result.followUps, ['Which renewals are at high risk?']);
});

test('dashboard drill-downs use scoped reads and preserve the conversation', async (t) => {
  const context = { client: { id: 3, name: 'Acme' } };
  mockQueries(t, (sql, params) => {
    if (sql.includes('INSERT INTO assistant_learning_memory')) return { rows: [] };
    assert.match(sql, /r\.tenant_id = \$1 AND r\.department_id = \$2/);
    assert.doesNotMatch(sql, /r\.client_id =/);
    assert.deepEqual(params, [tenantId, 2]);
    if (sql.includes('COUNT(*) OVER ()')) return { rows: [{ id: 9, total: 30, client_name: 'Acme', value: 300 }] };
    assert.match(sql, /r\.renewal_date = CURRENT_DATE/);
    return { rows: [] };
  });
  const open = await ask(DAILY_DRILLDOWNS.open, departmentAdmin, {}, context);
  assert.match(open.answer, /Showing 1 of 30/);
  assert.equal(open.evidence[0].id, 9);
  const today = await ask(DAILY_DRILLDOWNS.today, departmentAdmin, {}, context);
  assert.equal(today.answer, 'Nothing is due today.');
  assert.deepEqual(today.context.client, context.client);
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

test('export requests resolve a saved answer or a supported live read', () => {
  for (const [format, label] of Object.entries(REMI_EXPORT_FORMATS)) {
    assert.deepEqual(readRemiExportRequest(`Export this as ${label}`), { format });
  }
  assert.deepEqual(readRemiExportRequest('convert this in excel'), { format: 'xlsx' });
  assert.deepEqual(readRemiExportRequest('give in in excel format'), { format: 'xlsx' });
  assert.deepEqual(readRemiExportRequest('Give me today’s RMT snapshot in Excel'), { format: 'xlsx', query: 'Show my daily renewal snapshot' });
  assert.deepEqual(readRemiExportRequest('Give me the same report in PDF with charts'), { format: 'pdf', sourceKind: 'report' });
  assert.deepEqual(readRemiExportRequest('Export the previous report to PowerPoint'), { format: 'pptx', sourceKind: 'report' });
  assert.deepEqual(readRemiExportRequest('Give me the quarterly report in Excel'), { format: 'xlsx', needsSource: true });
  assert.equal(readRemiExportRequest('How do I open a report in Excel?'), null);
  assert.equal(readRemiExportRequest('Show me how to open this report in Excel'), null);
  assert.equal(readRemiExportRequest('Email the report as a PDF'), null);
  assert.deepEqual(readRemiExportRequest('Show renewals due today and unpaid invoices, then export the combined report as Excel'), {
    format: 'xlsx', query: 'Show renewals due today and unpaid invoices', reportOnly: true,
  });
});

test('Remi reads multiple scoped reports and leaves unrecognized actions for clarification', async (t) => {
  const statements = [];
  mockQueries(t, (sql, params) => {
    assert.match(sql, /r\.tenant_id = \$1 AND r\.department_id = \$2/);
    assert.deepEqual(params, [tenantId, departmentAdmin.departmentId]);
    statements.push(sql);
    return { rows: [] };
  });
  const result = await ask('Renewals due today; then show unpaid invoices; then delete renewal DEMO-0007', departmentAdmin, {});
  assert.equal(result.intent, 'report_plan');
  assert.equal(statements.length, 2);
  assert.match(statements[0], /r\.renewal_date = CURRENT_DATE/);
  assert.match(statements[1], /r\.invoice_status = 'Sent'/);
  assert.deepEqual(result.table.rows.map(row => row[0]), ['Renewals due', 'Unpaid invoices', 'Request 3']);
  assert.match(result.answer, /separate request/);
  assert.equal(result.actionCard, null);
  assert.equal(await askForReport('Delete renewal DEMO-0007', departmentAdmin, {}, {}, new Date(), true), null);
  assert.deepEqual(planRemiReports('Renewals due today; unpaid invoices; anomalies; expired renewals; vendor risk'), { tooMany: true });
});

test('risk and unpaid overlap uses one scoped query and requires finance visibility', async (t) => {
  let reads = 0;
  mockQueries(t, (sql, params) => {
    reads++;
    assert.match(sql, /r\.tenant_id = \$1 AND r\.department_id = \$2/);
    assert.match(sql, /k\.tier IN \('high','critical'\)/);
    assert.match(sql, /COALESCE\(r\.payment_amount, 0\) < r\.invoice_value/);
    assert.deepEqual(params, [tenantId, departmentAdmin.departmentId]);
    return { rows: [{ id: 91, client_name: 'Fixture', unique_id: 'DEMO-9100', service: 'Service A',
      invoice_number: 'INV-91', tier: 'high', outstanding: 1500, match_count: 1, total_outstanding: 1500 }] };
  });
  const question = 'Which renewals are both high risk and have unpaid invoices?';
  const report = await ask(question, departmentAdmin, {});
  assert.match(report.answer, /1 open high- or critical-risk renewal has an unpaid sent invoice/);
  assert.match(report.answer, /₹1,500/);
  assert.equal(report.evidence[0].id, 91);
  const restricted = await ask(question, { ...departmentAdmin, role: 'user' }, { allow_user_view_cost: false });
  assert.match(restricted.answer, /restricted/);
  assert.equal(reads, 1);
});

test('export follow-ups resolve earlier tabular replies and ignore duplicate exports and small talk', () => {
  const first = { id: 'first', role: 'assistant', table: { columns: ['Category', 'Count'], rows: [['Open', 3]] } };
  const firstSource = readRemiExportSource(first);
  const history = [
    first,
    { id: 'export', role: 'assistant', exportSourceMessageId: first.id, artifact: { source: firstSource } },
    { id: 'second', role: 'assistant', text: '| Category | Count |\n| --- | --- |\n| Overdue | 7 |' },
    { id: 'notes', role: 'assistant', text: 'Confirm the vendor first.' },
    { id: 'thanks', role: 'assistant', text: 'You’re welcome!', intent: 'thanks' },
  ];
  assert.equal(findRemiExportSource(history, readRemiExportRequest('give in in excel format')).sourceMessageId, 'notes');
  assert.equal(findRemiExportSource(history, readRemiExportRequest('the last report in Excel')).sourceMessageId, 'second');
  assert.equal(findRemiExportSource(history, readRemiExportRequest('second report in .xlsx please')).sourceMessageId, 'second');
  assert.deepEqual(findRemiExportSource(history, { format: 'xlsx' }, 'first').source, firstSource);
  assert.equal(findRemiExportSource(history.slice(-2), readRemiExportRequest('same report in PDF')).sourceMessageId, 'notes');
  assert.equal(findRemiExportSource(history.slice(-2), readRemiExportRequest('the table in Excel')), null);
  assert.equal(findRemiExportSource([], readRemiExportRequest('give in in excel format')), null);
});

test('an older chat reply exports a real workbook with numeric amounts and its breakdown', async () => {
  const source = readRemiExportSource({
    text: [
      'Today’s report',
      '| Category | Count | Total Value (₹) |',
      '| --- | ---: | ---: |',
      '| Due today | 2 | 2,20,000 |',
      '| Open anomalies | 18 | - |',
      '|   =1+1 | 0 | 0 |',
      '**Due Today Breakdown:**',
      '- Example customer: ₹92,890',
    ].join('\n'),
  });
  const artifact = await createRemiArtifact('xlsx', source);
  // A restored export has only the saved report and metadata, without a cached Blob.
  const restored = JSON.parse(JSON.stringify(artifact));
  const blob = await getRemiArtifactFile(restored);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await blob.arrayBuffer());
  const table = workbook.getWorksheet('Table 1');
  assert.equal(table.getCell('B2').value, 2);
  assert.equal(table.getCell('C2').value, 220000);
  assert.equal(table.getCell('A4').value, '=1+1');
  assert.equal(workbook.getWorksheet('Notes').getCell('A4').value, '- Example customer: ₹92,890');
  const csv = await getRemiArtifactFile(await createRemiArtifact('csv', source));
  assert.match(await csv.text(), /'=1\+1/);
  assert.match(await csv.text(), /Due today,2,220000/);
});

test('a daily snapshot retains exact figures when exported again in another format', async () => {
  const amount = value => ({ value, label: 'rounded display value' });
  const source = readRemiExportSource({
    text: 'Here’s your daily report.',
    visual: {
      version: 1, kind: 'daily_dashboard', date: '04/12/2026', summary: 'Renewals overview.',
      metrics: { open: { count: 5, amount: amount(200003.75) }, risk: { count: 2, amount: amount(12000) },
        today: { count: 1, amount: amount(8000) }, upcoming: 3, lapsed: 1, anomalies: 4, approvals: 0 },
    },
  });
  const first = await createRemiArtifact('xlsx', source);
  const previous = readRemiExportSource({ artifact: first });
  assert.equal(previous, source);
  assert.equal(previous.chart.entries[1].value, 188003.75);
  const json = await getRemiArtifactFile(await createRemiArtifact('json', previous));
  const report = JSON.parse(await json.text());
  assert.deepEqual(report.tables[0].rows[1], ['Open renewals', 5, 200003.75]);
  assert.ok(!report.tables[0].rows.some(row => row[0] === 'Unpaid invoices'));
  const pdf = await getRemiArtifactFile(await createRemiArtifact('pdf', previous));
  assert.equal(pdf.type, 'application/pdf');
  assert.match(await pdf.slice(0, 8).text(), /^%PDF-1\./);
});
