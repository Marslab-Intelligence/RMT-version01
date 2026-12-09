// Industry templates. Applying one fills the tenant's terminology, custom attributes, renewal types, workflow,
// closure reasons, approval/escalation rules and intelligence preset — nothing here is hard-wired into the core.
const T = (client, renewal, service, owner, extra = {}) => ({ client, clients: `${client}s`, renewal, renewals: `${renewal}s`, service, services: `${service}s`, owner, value: 'Contract value', vendor: 'Vendor', ...extra });
const f = (key, label, type = 'text', o = {}) => ({ key, label, type, options: [], required: false, show_in_list: false, help: '', ...o });
const st = (key, label, kind) => ({ key, label, kind });
const common = {
  closure: [
    ['won', 'Renewed as is'], ['won', 'Renewed with upsell'], ['won', 'Renewed at reduced scope'],
    ['lost', 'Price too high'], ['lost', 'Moved to a competitor'], ['lost', 'Budget cut'], ['lost', 'No response'],
    ['cancelled', 'Service no longer needed'], ['cancelled', 'Business closed'], ['cancelled', 'Replaced in-house'],
  ],
  escalation: [{ name: 'Not quoted 30 days before renewal', days_before: 30, stage_kinds: ['open', 'engaged'], notify_role: 'dept_admin', message: 'Renewal is 30 days away and no quotation has been sent.' }, { name: 'Unapproved 7 days before renewal', days_before: 7, stage_kinds: ['open', 'engaged', 'quote', 'approval'], notify_role: 'super_admin', message: 'Renewal is a week away and still not confirmed.' }],
};
const stagesStd = [st('not_started', 'Not started', 'open'), st('contacted', 'Client contacted', 'engaged'), st('quote_sent', 'Quote sent', 'quote'), st('awaiting_approval', 'Awaiting approval', 'approval'), st('renewed', 'Renewed', 'won'), st('lost', 'Lost', 'lost'), st('cancelled', 'Cancelled', 'cancelled')];

export const TEMPLATES = {
  software: {
    label: 'Software licensing & IT services', description: 'Licences, subscriptions, cloud and managed-service renewals.',
    terminology: T('Client', 'Renewal', 'Service', 'Contact person'),
    fields: [f('license_key', 'Licence / subscription ID'), f('seats', 'Seats / users', 'number', { show_in_list: true }), f('tenant_domain', 'Tenant / domain')],
    types: [['software_licence', 'Software licence', 'software_licence', 'per_seat', 45], ['subscription', 'Cloud subscription', 'subscription', 'subscription', 30], ['managed_service', 'Managed service', 'service_agreement', 'flat_fee', 30]],
    stages: stagesStd, closure: common.closure, escalation: common.escalation,
    approvals: [{ name: 'Large renewal needs admin approval', min_value: 500000, approver_role: 'dept_admin' }],
    pricing: 'per_seat', margin: 20,
  },
  equipment: {
    label: 'Equipment maintenance (AMC)', description: 'Annual maintenance contracts for machines, IT hardware and plant.',
    terminology: T('Customer', 'Contract', 'Equipment', 'Account manager'),
    fields: [f('asset_tag', 'Asset tag', 'text', { show_in_list: true }), f('serial_number', 'Serial number'), f('site', 'Site / location', 'text', { show_in_list: true }), f('sla_level', 'SLA level', 'select', { options: ['Standard', 'Priority', '24x7'] }), f('last_service_date', 'Last service date', 'date'), f('visits_per_year', 'Preventive visits / year', 'number')],
    types: [['amc_comprehensive', 'Comprehensive AMC', 'maintenance', 'flat_fee', 60], ['amc_non_comprehensive', 'Non-comprehensive AMC', 'maintenance', 'flat_fee', 45], ['extended_warranty', 'Extended warranty', 'warranty', 'per_unit', 60]],
    stages: [st('due', 'Contract due', 'open'), st('inspection', 'Inspection scheduled', 'engaged'), st('quote_sent', 'Quote sent', 'quote'), st('awaiting_po', 'Awaiting PO', 'approval'), st('renewed', 'Renewed', 'won'), st('lost', 'Lost', 'lost'), st('cancelled', 'Cancelled', 'cancelled')],
    closure: common.closure, escalation: [{ name: 'No inspection 45 days before expiry', days_before: 45, stage_kinds: ['open'], notify_role: 'dept_admin', message: 'No inspection booked 45 days before expiry.' }, ...common.escalation],
    approvals: [{ name: 'High-value AMC', min_value: 300000, approver_role: 'dept_admin' }],
    pricing: 'flat_fee', margin: 25,
  },
  healthcare: {
    label: 'Healthcare equipment service', description: 'Service agreements for medical devices, with compliance dates.',
    terminology: T('Facility', 'Service agreement', 'Device', 'Biomedical contact'),
    fields: [f('device_model', 'Device model', 'text', { show_in_list: true }), f('serial_number', 'Serial number'), f('department', 'Hospital department'), f('calibration_due', 'Calibration due', 'date', { show_in_list: true }), f('regulatory_id', 'Regulatory / licence no.'), f('risk_class', 'Device risk class', 'select', { options: ['Class A', 'Class B', 'Class C', 'Class D'] })],
    types: [['device_service', 'Device service agreement', 'maintenance', 'flat_fee', 90], ['calibration', 'Calibration contract', 'maintenance', 'per_unit', 60], ['warranty', 'Extended warranty', 'warranty', 'per_unit', 90]],
    stages: [st('due', 'Agreement due', 'open'), st('compliance', 'Compliance check', 'engaged'), st('quote_sent', 'Quote sent', 'quote'), st('biomed_approval', 'Biomedical approval', 'approval'), st('renewed', 'Renewed', 'won'), st('lost', 'Lost', 'lost'), st('cancelled', 'Cancelled', 'cancelled')],
    closure: [...common.closure, ['lost', 'Device decommissioned'], ['cancelled', 'Regulatory change']], escalation: [{ name: 'Calibration window', days_before: 60, stage_kinds: ['open', 'engaged'], notify_role: 'dept_admin', message: 'Compliance-sensitive agreement expiring in 60 days.' }, ...common.escalation],
    approvals: [{ name: 'Capital-value agreement', min_value: 250000, approver_role: 'super_admin' }],
    pricing: 'flat_fee', margin: 30,
  },
  telecom: {
    label: 'Telecom & connectivity', description: 'Circuits, bandwidth and managed connectivity contracts.',
    terminology: T('Subscriber', 'Contract', 'Circuit', 'Account owner'),
    fields: [f('circuit_id', 'Circuit / line ID', 'text', { show_in_list: true }), f('bandwidth_mbps', 'Bandwidth (Mbps)', 'number', { show_in_list: true }), f('site', 'Site'), f('carrier', 'Carrier'), f('static_ips', 'Static IPs', 'number')],
    types: [['leased_line', 'Leased line', 'connectivity', 'subscription', 60], ['broadband', 'Broadband', 'connectivity', 'subscription', 30], ['voice', 'Voice / SIP', 'connectivity', 'usage_based', 30]],
    stages: stagesStd, closure: [...common.closure, ['lost', 'Switched carrier']], escalation: common.escalation,
    approvals: [{ name: 'Multi-year commitment', min_value: 400000, approver_role: 'dept_admin' }],
    pricing: 'subscription', margin: 15,
  },
  facilities: {
    label: 'Facilities management', description: 'Cleaning, security, HVAC and building-services agreements.',
    terminology: T('Client', 'Agreement', 'Service scope', 'Site manager'),
    fields: [f('site', 'Site / building', 'text', { show_in_list: true }), f('scope', 'Scope of work', 'textarea'), f('frequency', 'Service frequency', 'select', { options: ['Daily', 'Weekly', 'Monthly', 'Quarterly'] }), f('headcount', 'Staff deployed', 'number'), f('area_sqft', 'Area (sq ft)', 'number')],
    types: [['fm_contract', 'Facility services contract', 'service_agreement', 'flat_fee', 60], ['hvac_amc', 'HVAC maintenance', 'maintenance', 'flat_fee', 45], ['security', 'Security services', 'service_agreement', 'per_unit', 45]],
    stages: stagesStd, closure: common.closure, escalation: common.escalation,
    approvals: [{ name: 'Large facilities contract', min_value: 600000, approver_role: 'dept_admin' }],
    pricing: 'flat_fee', margin: 18,
  },
  manufacturing: {
    label: 'Manufacturing & supply', description: 'Supplier agreements, tooling and spare-parts contracts.',
    terminology: T('Customer', 'Contract', 'Product line', 'Account manager'),
    fields: [f('plant', 'Plant / unit'), f('part_family', 'Part family'), f('min_order_qty', 'Minimum order quantity', 'number'), f('lead_time_days', 'Lead time (days)', 'number')],
    types: [['supply_agreement', 'Supply agreement', 'contract', 'per_unit', 60], ['tooling', 'Tooling & spares', 'maintenance', 'per_unit', 45]],
    stages: stagesStd, closure: common.closure, escalation: common.escalation,
    approvals: [{ name: 'Large supply agreement', min_value: 1000000, approver_role: 'super_admin' }],
    pricing: 'per_unit', margin: 22,
  },
  education: {
    label: 'Education & institutions', description: 'Software, hardware and service renewals for schools and universities.',
    terminology: T('Institution', 'Renewal', 'Programme', 'Coordinator'),
    fields: [f('campus', 'Campus', 'text', { show_in_list: true }), f('students', 'Students covered', 'number'), f('academic_year', 'Academic year'), f('funding_source', 'Funding source', 'select', { options: ['Institution', 'Grant', 'Government', 'Parent body'] })],
    types: [['licence', 'Campus licence', 'software_licence', 'per_seat', 60], ['service', 'Service contract', 'service_agreement', 'flat_fee', 45]],
    stages: stagesStd, closure: [...common.closure, ['lost', 'Grant not renewed']], escalation: common.escalation,
    approvals: [{ name: 'Needs management sign-off', min_value: 400000, approver_role: 'dept_admin' }],
    pricing: 'per_seat', margin: 20,
  },
};

export const PRICING_MODELS = { per_unit: 'Per unit', per_seat: 'Per seat / user', subscription: 'Subscription (recurring)', flat_fee: 'Flat fee', usage_based: 'Usage based', milestone: 'Milestone based' };
export const STAGE_KINDS = { open: 'Not started', engaged: 'In progress', quote: 'Quotation stage', approval: 'Awaiting approval', won: 'Renewed (won)', lost: 'Lost', cancelled: 'Cancelled' };
// How a stage's kind maps onto the renewal_confirmation value the rest of RMT already understands.
export const KIND_TO_CONFIRMATION = { open: 'pending', engaged: 'reminder_sent', quote: 'quote_sent', approval: 'awaiting_client_approval', won: 'renewed', lost: 'lost', cancelled: 'cancelled' };
export const CONFIRMATION_TO_KIND = { pending: 'open', reminder_sent: 'engaged', quote_sent: 'quote', awaiting_client_approval: 'approval', payment_pending: 'approval', renewed: 'won', lost: 'lost', cancelled: 'cancelled', service_discontinued: 'cancelled' };
