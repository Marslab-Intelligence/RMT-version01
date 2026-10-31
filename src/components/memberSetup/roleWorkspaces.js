/*
 * What each role's workspace contains, for the live preview in the add / edit member dialog.
 * `nav` mirrors the role's real sidebar (Layout.jsx, CeoSidebar.jsx, InfraLayout.jsx), shortened to its main entries;
 * `panels` are the dashboard tiles that role lands on; `own` (if set) is how the title reads after a name ("Maya’s workspace"). Keys shared between roles (renewals, quotations…) let the preview
 * move a piece instead of replacing it when the role changes. Figures in panels are illustrative shapes, not data.
 */
export const NAV = {
  home: 'Dashboard', renewals: 'Renewals', clients: 'Clients', quotations: 'Quotations', intel: 'Renewal Intelligence', ask: 'Ask RMT',
  users: 'Users & Access', billing: 'Billing', audit: 'Audit & Compliance', analytics: 'Analytics', team: 'Team Management',
  insights: 'Department Insights', finance: 'Financial Intelligence', email: 'Email Center', visits: 'Field Visits', alerts: 'Notifications',
  brief: 'Executive Brief', quarter: 'Quarter Review', performance: 'Company Performance', departments: 'Departments',
  forecast: 'Forecast & Outlook', risk: 'Risk & Attention', reports: 'Reports',
};

export const PANELS = {
  orgRenewals: { title: 'Organization renewals', fig: { kind: 'line', pts: [.3, .45, .4, .62, .58, .8, .74], cap: 'last 7 weeks', tag: '+12%' } },
  seats: { title: 'Seats & plan', fig: { kind: 'prog', rows: [['Seats used', 72], ['Departments', 48], ['Renewals', 61]] } },
  audit: { title: 'Audit trail', fig: { kind: 'list', rows: [['Role changed', 'now', 'a'], ['Export · renewals', '2 h'], ['Sign-in from new device', '1 d']] } },
  revenue: { title: 'Revenue', fig: { kind: 'bars', v: [40, 56, 48, 70, 62, 84], cap: 'month to date' } },
  health: { title: 'Company health', fig: { kind: 'num', n: '86', cap: 'score out of 100', tag: '+4' } },
  forecast: { title: 'Forecast & outlook', fig: { kind: 'line', pts: [.4, .48, .52, .6, .66, .72, .8], cap: 'next two quarters' } },
  risk: { title: 'Risk & attention', fig: { kind: 'list', rows: [['Lapsing high-value contract', 'today', 'a'], ['Margin below floor', '3 d', 'a'], ['Vendor price rise', '1 w']] } },
  deptCompare: { title: 'Departments', fig: { kind: 'bars', v: [62, 48, 80, 36, 55], cap: 'revenue by department' } },
  queue: { title: 'Renewal queue', fig: { kind: 'list', rows: [['Microsoft 365 · 40 seats', '3 d', 'a'], ['Firewall AMC', '9 d'], ['AWS hosting', '2 w']] } },
  teamPerf: { title: 'Team performance', fig: { kind: 'prog', rows: [['Renewed on time', 84], ['Quotes answered', 66], ['Follow-ups done', 52]] } },
  deptRevenue: { title: 'Department revenue', fig: { kind: 'bars', v: [44, 60, 52, 74, 66, 88], cap: 'this quarter' } },
  approvals: { title: 'Awaiting approval', fig: { kind: 'num', n: '5', cap: 'quotes and edits' } },
  dueWeek: { title: 'Due this week', fig: { kind: 'list', rows: [['Adobe licences', 'Mon', 'a'], ['Backup storage', 'Wed'], ['Domain renewal', 'Fri']] } },
  myRenewals: { title: 'My renewals', fig: { kind: 'num', n: '24', cap: 'active, 3 due soon' } },
  quotesSent: { title: 'Quotes sent', fig: { kind: 'line', pts: [.2, .35, .3, .5, .46, .64, .7], cap: 'last 7 days' } },
  followups: { title: 'Follow-ups', fig: { kind: 'checks', rows: [['Call about renewal terms', true], ['Send revised quote', false], ['Confirm PO number', false]] } },
  readOnly: { title: 'What they see', fig: { kind: 'checks', rows: [['Client, service, vendor, status', true], ['Renewal date and quantity', true], ['Values, profit, pricing', false]] } },
};

export const ROLES = {
  super_admin: {
    label: 'Super Admin', short: 'Owner, billing and security', workspace: 'Command Center', template: 'Organization owner',
    nav: ['home', 'renewals', 'clients', 'quotations', 'users', 'billing', 'audit', 'analytics'],
    panels: ['orgRenewals', 'seats', 'audit', 'revenue'],
  },
  ceo: {
    label: 'CEO / Executive', short: 'Company-wide overview', workspace: 'Executive Suite', template: 'Executive view',
    nav: ['home', 'brief', 'quarter', 'performance', 'departments', 'forecast', 'risk', 'reports'],
    panels: ['health', 'forecast', 'risk', 'deptCompare'],
  },
  dept_admin: {
    label: 'Dept Admin', short: 'Leads a department', workspace: 'Operations Hub', template: 'Department lead',
    nav: ['home', 'renewals', 'clients', 'quotations', 'team', 'insights', 'finance', 'email'],
    panels: ['queue', 'teamPerf', 'deptRevenue', 'approvals'],
  },
  user: {
    label: 'Team User', short: 'Handles renewals and quotes', workspace: 'My Workspace', own: 'workspace', template: 'Service specialist',
    nav: ['home', 'renewals', 'clients', 'quotations', 'intel', 'ask', 'visits', 'alerts'],
    panels: ['dueWeek', 'myRenewals', 'quotesSent', 'followups'],
  },
  infra_manager: {
    label: 'Infra Manager', short: 'Read-only, chosen departments', workspace: 'Infra view', template: 'Read-only observer',
    nav: ['home', 'renewals'],
    panels: ['readOnly'],
  },
};

/* roles that need one department; the Infra Manager picks several; the rest are organization-wide */
export const needsDepartment = role => role === 'user' || role === 'dept_admin';
export const pickManyDepartments = role => role === 'infra_manager';
