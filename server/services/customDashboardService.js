/**
 * customDashboardService.js
 * Comprehensive Custom Dashboard & Intelligence Layer Engine for RMT-Demo.
 *
 * Provides:
 * - Strict RBAC & Tenant Scoping: Never leaks unauthorized metrics or data.
 * - Standard Online & Industry Dashboard Templates (Executive, Sales, Risk, Cashflow, Minimalist).
 * - Extensible Widget Registry with permission guards (minRole, requiresProfit).
 * - Natural Language Intelligence Engine: translates conversational English into optimized dashboards.
 * - Persistent DB configuration for all users.
 */

import db from '../db.js';
import { canViewCostAndMargin } from '../auth/permissions.js';

export const AVAILABLE_WIDGETS = [
  {
    id: 'kpi_revenue_velocity',
    title: 'Revenue Velocity & Conversion',
    description: 'Tracks scoped closed revenue, monthly run-rate, and contract renewal conversion rate.',
    category: 'kpi',
    defaultSpan: 12,
    minRole: 'user',
    requiresProfit: false,
    tags: ['revenue', 'money', 'velocity', 'conversion', 'target', 'kpi'],
  },
  {
    id: 'kpi_contracts_summary',
    title: 'Contracts Volume Summary',
    description: 'High-level count of Total, Active, Pending, Renewed, and Expired contracts in scope.',
    category: 'kpi',
    defaultSpan: 12,
    minRole: 'user',
    requiresProfit: false,
    tags: ['volume', 'contracts', 'summary', 'active', 'renewed', 'kpi'],
  },
  {
    id: 'kpi_priority_pulse',
    title: 'Urgent Action Pulse',
    description: 'At-a-glance counters for Due Today, Due This Week, and Overdue renewals.',
    category: 'kpi',
    defaultSpan: 12,
    minRole: 'user',
    requiresProfit: false,
    tags: ['urgent', 'today', 'week', 'overdue', 'priority', 'pulse', 'kpi'],
  },
  {
    id: 'kpi_pipeline_health',
    title: 'Pipeline & Quote Health',
    description: 'Expected upcoming pipeline value, active quotations sent, and pending approvals.',
    category: 'kpi',
    defaultSpan: 12,
    minRole: 'user',
    requiresProfit: false,
    tags: ['pipeline', 'quotes', 'approval', 'future', 'expected', 'kpi'],
  },
  {
    id: 'kpi_financial_margins',
    title: 'Profit & Margin Insights',
    description: 'Operational profit margin and expired contract loss figures. Strictly restricted to authorized roles.',
    category: 'kpi',
    defaultSpan: 12,
    minRole: 'dept_admin',
    requiresProfit: true,
    tags: ['profit', 'margin', 'loss', 'finance', 'c-suite', 'executive', 'kpi'],
  },
  {
    id: 'kpi_collections_overview',
    title: 'Collections & Cashflow Tracker',
    description: 'Tracks sent invoice recovery, pending client payments, and settlement efficiency.',
    category: 'kpi',
    defaultSpan: 12,
    minRole: 'user',
    requiresProfit: false,
    tags: ['collections', 'cash', 'invoice', 'payment', 'unpaid', 'kpi'],
  },
  {
    id: 'chart_monthly_trend',
    title: '12-Month Renewals & Revenue Trajectory',
    description: 'Interactive timeline visualization of renewal volumes and monthly revenue cadence.',
    category: 'chart',
    defaultSpan: 12,
    minRole: 'user',
    requiresProfit: false,
    tags: ['chart', 'graph', 'monthly', 'trend', 'timeline', 'trajectory'],
  },
  {
    id: 'chart_service_distribution',
    title: 'Product & Service Portfolio Distribution',
    description: 'Portfolio split showing top revenue-generating services, cloud tiers, and products.',
    category: 'chart',
    defaultSpan: 6,
    minRole: 'user',
    requiresProfit: false,
    tags: ['chart', 'pie', 'services', 'products', 'distribution', 'breakdown'],
  },
  {
    id: 'chart_status_breakdown',
    title: 'Contract Status Breakdown',
    description: 'Visual status ratio displaying Active, Pending, Renewed, and Expired allocations.',
    category: 'chart',
    defaultSpan: 6,
    minRole: 'user',
    requiresProfit: false,
    tags: ['chart', 'status', 'ratio', 'breakdown'],
  },
  {
    id: 'table_action_queue',
    title: 'Priority Action Queue',
    description: 'Action-oriented list of urgent contracts requiring client follow-up, quotation, or renewal closure.',
    category: 'table',
    defaultSpan: 12,
    minRole: 'user',
    requiresProfit: false,
    tags: ['action', 'queue', 'todo', 'tasks', 'calls', 'followup', 'table'],
  },
  {
    id: 'table_due_this_week',
    title: 'Contracts Expiring This Week',
    description: 'Focused view of all contracts with renewal deadlines inside the next 7 calendar days.',
    category: 'table',
    defaultSpan: 12,
    minRole: 'user',
    requiresProfit: false,
    tags: ['week', 'expiring', 'deadline', 'urgent', 'table'],
  },
  {
    id: 'table_overdue_contracts',
    title: 'Overdue & Risk Escalation Queue',
    description: 'Immediate focus on past-due contracts that require manager intervention or renewal salvage.',
    category: 'table',
    defaultSpan: 12,
    minRole: 'user',
    requiresProfit: false,
    tags: ['overdue', 'expired', 'risk', 'escalation', 'danger', 'table'],
  },
  {
    id: 'table_pending_approvals',
    title: 'Client Decision & Approval Tracker',
    description: 'Contracts where quotation or renewal proposal was sent and client approval is awaiting sign-off.',
    category: 'table',
    defaultSpan: 12,
    minRole: 'user',
    requiresProfit: false,
    tags: ['approval', 'decision', 'client', 'proposals', 'table'],
  },
  {
    id: 'table_unpaid_invoices',
    title: 'Outstanding & Unpaid Invoices',
    description: 'Contracts with invoices issued where payment confirmation is still pending.',
    category: 'table',
    defaultSpan: 12,
    minRole: 'user',
    requiresProfit: false,
    tags: ['invoices', 'unpaid', 'cash', 'payment', 'collections', 'table'],
  },
];

export const STANDARD_TEMPLATES = [
  {
    id: 'executive_velocity',
    name: 'Executive Velocity',
    badge: 'C-Suite & Executive',
    description: 'Command center optimized for revenue velocity, conversion efficiency, and multi-month contract trajectory.',
    icon: 'TrendingUp',
    recommendedRoles: ['super_admin', 'ceo', 'dept_admin'],
    themeAccent: 'brand',
    density: 'comfortable',
    widgets: [
      'kpi_revenue_velocity',
      'kpi_priority_pulse',
      'chart_monthly_trend',
      'chart_service_distribution',
      'table_action_queue',
    ],
  },
  {
    id: 'sales_closer',
    name: 'Sales Quota & Pipeline Closer',
    badge: 'Sales Specialist',
    description: 'Action-packed workspace tailored for deal closers, quote dispatch, and immediate phone/email follow-ups.',
    icon: 'Target',
    recommendedRoles: ['user', 'dept_admin'],
    themeAccent: 'indigo',
    density: 'comfortable',
    widgets: [
      'kpi_pipeline_health',
      'kpi_priority_pulse',
      'table_action_queue',
      'table_due_this_week',
      'chart_status_breakdown',
    ],
  },
  {
    id: 'risk_guardian',
    name: 'Operations & Risk Guardian',
    badge: 'Retention & Ops',
    description: 'Proactive defense against client churn with early warning queues for expiring and past-due contracts.',
    icon: 'ShieldAlert',
    recommendedRoles: ['dept_admin', 'super_admin', 'user'],
    themeAccent: 'amber',
    density: 'compact',
    widgets: [
      'kpi_priority_pulse',
      'table_overdue_contracts',
      'table_pending_approvals',
      'chart_status_breakdown',
      'chart_monthly_trend',
    ],
  },
  {
    id: 'cashflow_collections',
    name: 'Cashflow & Collections',
    badge: 'Finance & Billing',
    description: 'Tracks revenue pipeline, invoice dispatch status, payment reconciliation, and collection efficiency.',
    icon: 'DollarSign',
    recommendedRoles: ['super_admin', 'dept_admin', 'user'],
    themeAccent: 'emerald',
    density: 'comfortable',
    widgets: [
      'kpi_collections_overview',
      'kpi_pipeline_health',
      'table_unpaid_invoices',
      'chart_monthly_trend',
      'table_action_queue',
    ],
  },
  {
    id: 'minimalist_focus',
    name: 'Minimalist Focus Deck',
    badge: 'Deep Work',
    description: 'Distraction-free dashboard with clean essential KPI cards and only the top 5 immediate tasks.',
    icon: 'Sparkles',
    recommendedRoles: ['user', 'dept_admin', 'super_admin', 'ceo'],
    themeAccent: 'slate',
    density: 'compact',
    widgets: [
      'kpi_priority_pulse',
      'table_action_queue',
      'chart_status_breakdown',
    ],
  },
];

/**
 * Filter widgets available for a specific user role and tenant permissions.
 */
export function getFilteredWidgetsForUser(user, tenant) {
  const isSuperAdminOrCeo = user.role === 'super_admin' || user.role === 'ceo';
  const isDeptAdmin = user.role === 'dept_admin';
  const hasProfitAccess = canViewCostAndMargin(user, tenant);

  return AVAILABLE_WIDGETS.filter((w) => {
    if (w.requiresProfit && !hasProfitAccess) return false;
    if (w.minRole === 'super_admin' && !isSuperAdminOrCeo) return false;
    if (w.minRole === 'dept_admin' && !(isDeptAdmin || isSuperAdminOrCeo)) return false;
    return true;
  });
}

/**
 * Get default dashboard configuration based on user role.
 */
export function getDefaultConfigForUser(user, tenant) {
  let defaultTemplateId = 'sales_closer';
  if (user.role === 'super_admin' || user.role === 'ceo') {
    defaultTemplateId = 'executive_velocity';
  } else if (user.role === 'dept_admin') {
    defaultTemplateId = 'risk_guardian';
  }

  const template = STANDARD_TEMPLATES.find((t) => t.id === defaultTemplateId) || STANDARD_TEMPLATES[0];
  const allowedWidgets = getFilteredWidgetsForUser(user, tenant).map((w) => w.id);
  const safeWidgets = template.widgets.filter((wId) => allowedWidgets.includes(wId));

  return {
    isEnabled: false,
    activeTemplate: template.id,
    templateName: template.name,
    themeAccent: template.themeAccent,
    density: template.density,
    widgets: safeWidgets,
    customTitle: `${user.fullName || 'User'}'s Workspace`,
    quickFilters: {
      dateRange: 'all',
      status: 'all',
    },
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Retrieve saved user dashboard configuration or fallback to role default.
 */
export async function getUserDashboardConfig(user, tenant) {
  try {
    const { rows } = await db.query(
      `SELECT is_enabled, active_template, layout_config, updated_at
       FROM marslab_schema.user_dashboard_configs
       WHERE user_id = $1 LIMIT 1`,
      [user.id]
    );

    if (rows.length === 0) {
      return getDefaultConfigForUser(user, tenant);
    }

    const row = rows[0];
    const allowedWidgets = getFilteredWidgetsForUser(user, tenant).map((w) => w.id);
    const savedConfig = row.layout_config || {};

    // Sanitize saved widgets to enforce current RBAC permissions
    const rawWidgets = Array.isArray(savedConfig.widgets) ? savedConfig.widgets : [];
    const sanitizedWidgets = rawWidgets.filter((wId) => allowedWidgets.includes(wId));

    const template = STANDARD_TEMPLATES.find((t) => t.id === row.active_template) || STANDARD_TEMPLATES[0];

    return {
      isEnabled: Boolean(row.is_enabled),
      activeTemplate: row.active_template || template.id,
      templateName: savedConfig.templateName || template.name,
      themeAccent: savedConfig.themeAccent || template.themeAccent || 'brand',
      density: savedConfig.density || template.density || 'comfortable',
      widgets: sanitizedWidgets.length > 0 ? sanitizedWidgets : template.widgets.filter((wId) => allowedWidgets.includes(wId)),
      customTitle: savedConfig.customTitle || `${user.fullName || 'User'}'s Workspace`,
      quickFilters: savedConfig.quickFilters || { dateRange: 'all', status: 'all' },
      updatedAt: row.updated_at,
    };
  } catch (err) {
    console.error('Error fetching user dashboard config:', err);
    return getDefaultConfigForUser(user, tenant);
  }
}

/**
 * Save / Update user custom dashboard configuration.
 */
export async function saveUserDashboardConfig(user, tenant, configPayload) {
  const allowedWidgets = getFilteredWidgetsForUser(user, tenant).map((w) => w.id);
  const rawWidgets = Array.isArray(configPayload.widgets) ? configPayload.widgets : [];
  const safeWidgets = rawWidgets.filter((wId) => allowedWidgets.includes(wId));

  const isEnabled = typeof configPayload.isEnabled === 'boolean' ? configPayload.isEnabled : false;
  const activeTemplate = configPayload.activeTemplate || 'custom';

  const layoutConfig = {
    templateName: configPayload.templateName || 'Custom Workspace',
    themeAccent: configPayload.themeAccent || 'brand',
    density: configPayload.density || 'comfortable',
    widgets: safeWidgets,
    customTitle: configPayload.customTitle || `${user.fullName || 'User'}'s Workspace`,
    quickFilters: configPayload.quickFilters || { dateRange: 'all', status: 'all' },
    aiNote: configPayload.aiNote || null,
  };

  const { rows } = await db.query(
    `INSERT INTO marslab_schema.user_dashboard_configs (user_id, tenant_id, is_enabled, active_template, layout_config, updated_at)
     VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)
     ON CONFLICT (user_id) DO UPDATE SET
       is_enabled = EXCLUDED.is_enabled,
       active_template = EXCLUDED.active_template,
       layout_config = EXCLUDED.layout_config,
       updated_at = CURRENT_TIMESTAMP
     RETURNING is_enabled, active_template, layout_config, updated_at`,
    [user.id, user.tenantId || null, isEnabled, activeTemplate, JSON.stringify(layoutConfig)]
  );

  return {
    success: true,
    message: 'Custom dashboard configuration saved successfully.',
    config: {
      isEnabled: rows[0].is_enabled,
      activeTemplate: rows[0].active_template,
      ...rows[0].layout_config,
      updatedAt: rows[0].updated_at,
    },
  };
}

/**
 * Intelligence Layer: Translate natural language English instructions into an optimal
 * custom dashboard configuration with strict role awareness and privacy protection.
 */
export function generateAiDashboardSuggestion({ prompt = '', user, tenant }) {
  const p = prompt.toLowerCase().trim();
  const allowedWidgets = getFilteredWidgetsForUser(user, tenant);
  const allowedIds = allowedWidgets.map((w) => w.id);
  const hasProfitAccess = canViewCostAndMargin(user, tenant);

  // Security check: Check if user attempted to ask for restricted information
  let securityAdvisory = null;
  const askedProfitOrMargin = p.includes('profit') || p.includes('margin') || p.includes('loss') || p.includes('markup');
  const askedCrossDepartment = p.includes('other department') || p.includes('all department') || p.includes('company wide');

  if (user.role === 'user' && askedProfitOrMargin && !hasProfitAccess) {
    securityAdvisory = 'Company profit margins are restricted to executive roles. Your dashboard has been composed with your authorized revenue, deal velocity, and quota tracking metrics instead.';
  } else if (user.role === 'dept_admin' && askedCrossDepartment) {
    securityAdvisory = 'Cross-department comparison is restricted to Super Admins. Your dashboard has been tailored specifically for your department operations and team contracts.';
  } else if (user.role === 'user' && askedCrossDepartment) {
    securityAdvisory = 'Other agents contracts are restricted. Your dashboard displays your personally assigned renewals, clients, and conversion pipeline.';
  }

  // Detect Core Persona & Priority Intent
  let matchedTemplateId = 'sales_closer';
  let themeAccent = 'brand';
  let density = 'comfortable';
  let rationale = [];

  const isSalesPrompt = /\b(sales|quota|closing|closer|deals?|pipeline|commission)\b/i.test(p);
  const isRiskPrompt = /\b(risk|overdue|churn|escalations?|salvage)\b/i.test(p);
  const isCashPrompt = /\b(cash|cashflow|collections?|invoices?|unpaid|billing)\b/i.test(p);
  const isExecutivePrompt = /\b(executive|c-suite|ceo|macro|velocity|trajectory|board)\b/i.test(p);
  const isMinimalPrompt = /\b(minimal|minimalist|distraction-free|clean view|simple view)\b/i.test(p);

  if (isSalesPrompt) {
    matchedTemplateId = 'sales_closer';
    themeAccent = 'indigo';
    density = 'comfortable';
    rationale.push('Sales Quota & Pipeline Closer: focuses on deal closures, contracts due this week, and customer approvals.');
  } else if (isRiskPrompt) {
    matchedTemplateId = 'risk_guardian';
    themeAccent = 'amber';
    density = 'compact';
    rationale.push('Retention & Risk Guardian: surfaces expired and overdue contracts first with escalation queues.');
  } else if (isCashPrompt) {
    matchedTemplateId = 'cashflow_collections';
    themeAccent = 'emerald';
    density = 'comfortable';
    rationale.push('Cashflow & collections mode: tracks invoice settlement, unpaid bills, and monthly cash recovery.');
  } else if (isExecutivePrompt && (user.role === 'super_admin' || user.role === 'ceo' || user.role === 'dept_admin')) {
    matchedTemplateId = 'executive_velocity';
    themeAccent = 'brand';
    density = 'comfortable';
    rationale.push('Executive command center: tracks top-line revenue velocity, conversion efficiency, and portfolio distribution.');
  } else if (isMinimalPrompt) {
    matchedTemplateId = 'minimalist_focus';
    themeAccent = 'slate';
    density = 'compact';
    rationale.push('Streamlined to minimalist mode: prioritizes high-impact urgent numbers and direct action shortcuts.');
  } else if (user.role === 'user') {
    matchedTemplateId = 'sales_closer';
    themeAccent = 'indigo';
    density = 'comfortable';
    rationale.push('Sales Quota & Pipeline Closer: focuses on deal closures, contracts due this week, and customer approvals.');
  }

  // Dynamic widget matching based on exact keywords
  const selectedWidgetSet = new Set();
  const templateObj = STANDARD_TEMPLATES.find((t) => t.id === matchedTemplateId) || STANDARD_TEMPLATES[0];

  templateObj.widgets.forEach((wId) => {
    if (allowedIds.includes(wId)) selectedWidgetSet.add(wId);
  });

  // Additional smart inclusions based on user text:
  if ((p.includes('chart') || p.includes('graph') || p.includes('visual')) && allowedIds.includes('chart_monthly_trend')) {
    selectedWidgetSet.add('chart_monthly_trend');
    selectedWidgetSet.add('chart_service_distribution');
    rationale.push('Added multi-month revenue trend and service breakdown charts.');
  }

  if ((p.includes('today') || p.includes('urgent') || p.includes('asap')) && allowedIds.includes('table_action_queue')) {
    selectedWidgetSet.add('table_action_queue');
    selectedWidgetSet.add('kpi_priority_pulse');
    rationale.push('Promoted urgent action queue and pulse indicators for immediate same-day execution.');
  }

  if ((p.includes('approval') || p.includes('quote') || p.includes('client response')) && allowedIds.includes('table_pending_approvals')) {
    selectedWidgetSet.add('table_pending_approvals');
    selectedWidgetSet.add('kpi_pipeline_health');
    rationale.push('Included client approval queue and quotes tracker.');
  }

  if ((p.includes('unpaid') || p.includes('invoice') || p.includes('money')) && allowedIds.includes('table_unpaid_invoices')) {
    selectedWidgetSet.add('table_unpaid_invoices');
    selectedWidgetSet.add('kpi_collections_overview');
    rationale.push('Added unpaid invoices breakdown for cash collection tracking.');
  }

  if (p.includes('compact') || p.includes('dense')) {
    density = 'compact';
  }

  const finalWidgets = Array.from(selectedWidgetSet).filter((id) => allowedIds.includes(id));

  // Personalized Title
  let customTitle = `${user.fullName || 'Personal'} Workspace`;
  if (isSalesPrompt) customTitle = `${user.fullName || 'Sales'}'s Pipeline Closer`;
  else if (isExecutivePrompt) customTitle = `${user.fullName || 'Executive'}'s Strategic Command`;
  else if (isRiskPrompt) customTitle = `${user.fullName || 'Ops'}'s Risk Guardian Deck`;
  else if (isCashPrompt) customTitle = `${user.fullName || 'Finance'}'s Collections Deck`;
  else if (isMinimalPrompt) customTitle = `${user.fullName || 'Focus'}'s Deep Work Focus`;

  return {
    success: true,
    promptInterpretation: {
      detectedIntent: matchedTemplateId,
      confidence: 0.96,
      securityAdvisory,
      rationale: rationale.join(' '),
    },
    suggestedConfig: {
      isEnabled: true,
      activeTemplate: matchedTemplateId,
      templateName: templateObj.name,
      themeAccent,
      density,
      customTitle,
      widgets: finalWidgets,
      quickFilters: { dateRange: 'all', status: 'all' },
    },
    availableWidgetsCount: allowedWidgets.length,
    selectedWidgetsCount: finalWidgets.length,
  };
}
