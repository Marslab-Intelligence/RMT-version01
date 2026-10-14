import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AVAILABLE_WIDGETS,
  STANDARD_TEMPLATES,
  getFilteredWidgetsForUser,
  generateAiDashboardSuggestion,
  getDefaultConfigForUser,
} from '../server/services/customDashboardService.js';

test('Custom Dashboard Service — Structure & Metadata', async (t) => {
  await t.test('Widgets catalog contains required keys and permissions', () => {
    assert.ok(AVAILABLE_WIDGETS.length >= 10, 'Should have at least 10 widgets defined');
    for (const w of AVAILABLE_WIDGETS) {
      assert.ok(w.id, 'Widget must have id');
      assert.ok(w.title, 'Widget must have title');
      assert.ok(w.category, 'Widget must have category');
      assert.ok(w.minRole, 'Widget must have minRole');
    }
  });

  await t.test('Templates catalog contains all 5 standard archetypes', () => {
    assert.equal(STANDARD_TEMPLATES.length, 5, 'Should have 5 standard curated templates');
    const ids = STANDARD_TEMPLATES.map((t) => t.id);
    assert.ok(ids.includes('executive_velocity'));
    assert.ok(ids.includes('sales_closer'));
    assert.ok(ids.includes('risk_guardian'));
    assert.ok(ids.includes('cashflow_collections'));
    assert.ok(ids.includes('minimalist_focus'));
  });
});

test('Custom Dashboard Service — Role-Based Access Control (RBAC)', async (t) => {
  await t.test('Regular user cannot see widgets requiring profit access when unauthorized', () => {
    const regularUser = { id: 10, role: 'user', fullName: 'Sales Agent' };
    const tenant = { view_costs_margin_enabled: false };

    const allowed = getFilteredWidgetsForUser(regularUser, tenant);
    const hasProfit = allowed.some((w) => w.id === 'kpi_financial_margins');
    assert.equal(hasProfit, false, 'Regular user without cost/margin permissions must NOT see financial margins widget');
  });

  await t.test('Super Admin has access to all widgets including profit and executive metrics', () => {
    const superAdmin = { id: 1, role: 'super_admin', fullName: 'Super Admin' };
    const tenant = { view_costs_margin_enabled: true };

    const allowed = getFilteredWidgetsForUser(superAdmin, tenant);
    const hasProfit = allowed.some((w) => w.id === 'kpi_financial_margins');
    assert.equal(hasProfit, true, 'Super Admin must have access to profit widgets');
  });

  await t.test('Default configuration tailored by role', () => {
    const user = { id: 10, role: 'user', fullName: 'Sales Specialist' };
    const admin = { id: 2, role: 'dept_admin', fullName: 'Ops Manager' };
    const ceo = { id: 1, role: 'ceo', fullName: 'Executive CEO' };

    const userDef = getDefaultConfigForUser(user, {});
    const adminDef = getDefaultConfigForUser(admin, {});
    const ceoDef = getDefaultConfigForUser(ceo, {});

    assert.equal(userDef.activeTemplate, 'sales_closer');
    assert.equal(adminDef.activeTemplate, 'risk_guardian');
    assert.equal(ceoDef.activeTemplate, 'executive_velocity');
  });
});

test('Custom Dashboard Service — Natural Language Intelligence Layer', async (t) => {
  await t.test('Translates sales rep prompt into sales_closer layout with urgent queues', () => {
    const user = { id: 10, role: 'user', fullName: 'Priya Sharma' };
    const res = generateAiDashboardSuggestion({
      prompt: 'I am a sales rep focusing on closing renewals due this week, quotes sent, and high priority follow-ups',
      user,
      tenant: {},
    });

    assert.equal(res.success, true);
    assert.equal(res.suggestedConfig.activeTemplate, 'sales_closer');
    assert.ok(res.suggestedConfig.widgets.includes('table_action_queue'));
    assert.ok(res.suggestedConfig.widgets.includes('table_due_this_week'));
    assert.equal(res.promptInterpretation.securityAdvisory, null, 'No security advisory for authorized request');
  });

  await t.test('Flags security advisory and suppresses restricted metrics if regular user asks for company profit', () => {
    const user = { id: 10, role: 'user', fullName: 'John Doe' };
    const res = generateAiDashboardSuggestion({
      prompt: 'Show me total company profit margins, markup, and all department revenues',
      user,
      tenant: { view_costs_margin_enabled: false },
    });

    assert.equal(res.success, true);
    assert.ok(res.promptInterpretation.securityAdvisory !== null, 'Must produce a security advisory');
    assert.ok(res.promptInterpretation.securityAdvisory.includes('restricted'), 'Advisory must explain restriction');
    assert.equal(res.suggestedConfig.widgets.includes('kpi_financial_margins'), false, 'Must NOT include profit margins');
  });

  await t.test('Translates minimalist request into minimalist focus deck', () => {
    const user = { id: 2, role: 'dept_admin', fullName: 'Alex Lee' };
    const res = generateAiDashboardSuggestion({
      prompt: 'I want a simple distraction-free view with only my urgent tasks and clean counters',
      user,
      tenant: {},
    });

    assert.equal(res.success, true);
    assert.equal(res.suggestedConfig.activeTemplate, 'minimalist_focus');
    assert.equal(res.suggestedConfig.density, 'compact');
  });
});
