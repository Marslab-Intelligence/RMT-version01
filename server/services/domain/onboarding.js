import db from '../../db.js';
import { getTenantId } from '../../context/tenantContext.js';
import { TEMPLATES } from './templates.js';
import { applyTemplate, ensureSeeded } from './service.js';
import { ELEMENTS, setOwnership, OWNER_SYSTEMS } from './sor.js';

export const STEPS = [
  { n: 1, key: 'business', title: 'Your business', help: 'Pick the template closest to what you renew.' },
  { n: 2, key: 'fields', title: 'Your data', help: 'Choose the details you track and which are mandatory.' },
  { n: 3, key: 'ownership', title: 'Who owns what', help: 'Tell RMT which system is the source of truth for each kind of data.' },
  { n: 4, key: 'integrations', title: 'Connections', help: 'Decide which systems RMT should work alongside.' },
  { n: 5, key: 'migration', title: 'Bring your data', help: 'Choose how existing renewals get into RMT.' },
  { n: 6, key: 'confirm', title: 'Review & activate', help: 'Check the summary and switch it on.' },
];
export const CORE_FIELDS = { client_name: 'Client name', service: 'Service', renewal_date: 'Renewal date', client_email: 'Client email', owner: 'Responsible person', contact_number: 'Phone', value: 'Contract value' };
export const MUST_REQUIRE = ['client_name', 'service', 'renewal_date'];
export const GROUPS = { 'Customer & account': 'customer', Contract: 'contract', Commercial: 'commercial', 'Invoice & payment': 'finance', Workflow: 'workflow' };
const FIN = ['none', 'zoho_books', 'quickbooks', 'xero', 'erpnext', 'custom_rest'];
const SYSTEMS = ['none', 'sap', 'oracle', 'netsuite', 'dynamics', 'salesforce', 'hubspot', 'zoho_crm', 'other'];
const CHANNELS = ['email', 'teams', 'slack', 'whatsapp', 'cliq'];

const tid = () => getTenantId();

export async function startSession(userId) {
  await ensureSeeded();
  const { rows } = await db.query(`SELECT * FROM onboarding_sessions WHERE status = 'active'`);
  if (rows[0]) return rows[0];
  const { rows: [cfg] } = await db.query('SELECT industry FROM tenant_config WHERE tenant_id = $1', [tid()]);
  const { rows: [t] } = await db.query('SELECT required_renewal_fields FROM tenants WHERE id = $1', [tid()]);
  const data = { industry: cfg?.industry || 'software', applyMode: 'merge', keepFields: null, requiredFields: t?.required_renewal_fields || ['client_name', 'service', 'renewal_date', 'client_email'], ownership: {}, integrations: { finance: 'none', erp: 'none', crm: 'none', channels: ['email'] }, migration: { method: 'import_file' } };
  const { rows: [s] } = await db.query(`INSERT INTO onboarding_sessions (tenant_id, step, data, started_by) VALUES ($1, 1, $2, $3) RETURNING *`, [tid(), JSON.stringify(data), userId]);
  return s;
}

/** Validates one step's answers; returns the cleaned partial or throws {status:400, errors}. */
export function validateStep(step, input, current) {
  const errors = [], out = {};
  switch (step) {
    case 1:
      if (!TEMPLATES[input.industry]) errors.push('Choose the business type that fits you best.'); else out.industry = input.industry;
      out.applyMode = input.applyMode === 'replace' ? 'replace' : 'merge';
      if (out.industry && out.industry !== current.industry) out.keepFields = null;   // different template ⇒ re-choose fields
      break;
    case 2: {
      const req = Array.isArray(input.requiredFields) ? input.requiredFields.filter(f => CORE_FIELDS[f]) : null;
      if (!req) errors.push('Choose the mandatory fields.'); else { const missing = MUST_REQUIRE.filter(f => !req.includes(f)); if (missing.length) errors.push(`${missing.map(m => CORE_FIELDS[m]).join(', ')} must stay mandatory — reminders cannot work without them.`); out.requiredFields = [...new Set([...MUST_REQUIRE, ...req])]; }
      const tpl = TEMPLATES[current.industry || input.industry];
      if (input.keepFields !== undefined && input.keepFields !== null) { const valid = new Set((tpl?.fields || []).map(f => f.key)); out.keepFields = (Array.isArray(input.keepFields) ? input.keepFields : []).filter(k => valid.has(k)); }
      break;
    }
    case 3: {
      const o = {};
      for (const g of Object.values(GROUPS)) {
        const v = input.ownership?.[g]; if (!v) { errors.push(`Choose who owns ${g} data.`); continue; }
        if (!OWNER_SYSTEMS.includes(v.owner)) { errors.push(`Unknown system for ${g}.`); continue; }
        o[g] = { owner: v.owner, twoWay: v.owner !== 'rmt' && !!v.twoWay };
      }
      out.ownership = o; break;
    }
    case 4: {
      const i = input.integrations || {};
      if (!FIN.includes(i.finance || 'none')) errors.push('Unknown finance system.');
      if (!SYSTEMS.includes(i.erp || 'none') || !SYSTEMS.includes(i.crm || 'none')) errors.push('Unknown ERP/CRM.');
      out.integrations = { finance: i.finance || 'none', erp: i.erp || 'none', crm: i.crm || 'none', channels: (Array.isArray(i.channels) ? i.channels : []).filter(c => CHANNELS.includes(c)) };
      break;
    }
    case 5: {
      const m = input.migration?.method;
      if (!['import_file', 'api_later', 'fresh'].includes(m)) errors.push('Choose how to bring in your renewals.'); else out.migration = { method: m, note: String(input.migration.note || '').slice(0, 300) };
      break;
    }
    case 6: out.confirmed = input.confirmed === true; if (!out.confirmed) errors.push('Tick the confirmation to activate.'); break;
    default: errors.push('Unknown step.');
  }
  if (errors.length) throw Object.assign(new Error(errors.join(' ')), { status: 400, errors });
  return out;
}

export async function saveStep(id, step, input) {
  const { rows: [s] } = await db.query('SELECT * FROM onboarding_sessions WHERE id = $1', [id]);
  if (!s) throw Object.assign(new Error('Onboarding not found.'), { status: 404 });
  if (s.status !== 'active') throw Object.assign(new Error('This onboarding is already finished.'), { status: 409 });
  step = parseInt(step, 10);
  if (step > 1 && step > s.step + 0 && step !== s.step) { /* allow only moving to a step the user already reached or the next one */ if (step > s.step) throw Object.assign(new Error('Finish the earlier steps first.'), { status: 400 }); }
  const cleaned = validateStep(step, input || {}, s.data);
  const data = { ...s.data, ...cleaned };
  const next = Math.min(STEPS.length, Math.max(s.step, step + 1));
  const { rows: [u] } = await db.query('UPDATE onboarding_sessions SET data = $2, step = $3, updated_at = NOW() WHERE id = $1 RETURNING *', [id, JSON.stringify(data), next]);
  return u;
}

export async function checklist() {
  const q = async (sql) => (await db.query(sql)).rows[0]?.n || 0;
  const [users, renewals, imports, fin, owners, cfg] = await Promise.all([
    q('SELECT COUNT(*)::int n FROM users WHERE is_active'), q('SELECT COUNT(*)::int n FROM renewals WHERE is_deleted = false'),
    q('SELECT COUNT(*)::int n FROM import_batches WHERE undone_at IS NULL'), q('SELECT COUNT(*)::int n FROM finance_integrations'), q('SELECT COUNT(*)::int n FROM data_ownership'),
    db.query('SELECT onboarding FROM tenant_config WHERE tenant_id = $1', [tid()]),
  ]);
  const completed = !!cfg.rows[0]?.onboarding?.completed_at;
  return [
    { key: 'setup', label: 'Business setup activated', done: completed, link: '/onboarding' },
    { key: 'ownership', label: 'Data ownership defined', done: owners > 0, link: '/setup?tab=ownership' },
    { key: 'team', label: 'Invite your team', done: users > 1, link: '/admin/users' },
    { key: 'data', label: 'Add or import your first renewals', done: renewals > 0 || imports > 0, link: '/renewals' },
    { key: 'finance', label: 'Connect your finance tool (optional)', done: fin > 0, optional: true, link: '/channels' },
  ];
}

export async function status(id) {
  const { rows: [s] } = await db.query('SELECT * FROM onboarding_sessions WHERE id = $1', [id]);
  if (!s) throw Object.assign(new Error('Onboarding not found.'), { status: 404 });
  const items = await checklist();
  const minutes = Math.round(((s.completed_at ? new Date(s.completed_at) : new Date()) - new Date(s.started_at)) / 60000);
  return { id: s.id, status: s.status, step: s.step, steps: STEPS, data: s.data, startedAt: s.started_at, completedAt: s.completed_at, minutesTaken: minutes, checklist: items, templates: Object.fromEntries(Object.entries(TEMPLATES).map(([k, v]) => [k, { label: v.label, description: v.description, terminology: v.terminology, fields: v.fields.map(f => ({ key: f.key, label: f.label, type: f.type })), stages: v.stages.map(x => x.label), types: v.types.map(t => t[1]) }])), coreFields: CORE_FIELDS, mustRequire: MUST_REQUIRE };
}

export async function complete(id, userId) {
  const { rows: [s] } = await db.query('SELECT * FROM onboarding_sessions WHERE id = $1', [id]);
  if (!s) throw Object.assign(new Error('Onboarding not found.'), { status: 404 });
  if (s.status !== 'active') throw Object.assign(new Error('This onboarding is already finished.'), { status: 409 });
  const d = s.data;
  for (let n = 1; n <= 5; n++) validateStep(n, { ...d, ownership: d.ownership, migration: d.migration, integrations: d.integrations }, d);
  if (d.confirmed !== true) throw Object.assign(new Error('Confirm the summary before activating.'), { status: 400 });
  await applyTemplate(d.industry, { replace: d.applyMode === 'replace', userId });
  // attributes the user chose not to keep are switched off
  if (Array.isArray(d.keepFields)) {
    const tplKeys = TEMPLATES[d.industry].fields.map(f => f.key);
    const drop = tplKeys.filter(k => !d.keepFields.includes(k));
    if (drop.length) await db.query(`UPDATE custom_field_defs SET active = FALSE WHERE entity = 'renewal' AND key = ANY($1)`, [drop]);
  }
  await db.query('UPDATE tenants SET required_renewal_fields = $2 WHERE id = $1', [tid(), JSON.stringify(d.requiredFields)]);
  // ownership per group → every element in the group
  for (const [el, def] of Object.entries(ELEMENTS)) {
    const g = d.ownership[GROUPS[def.group]]; if (!g) continue;
    await setOwnership(el, g.owner === 'rmt' ? { owner_system: 'rmt', direction: 'none' } : { owner_system: g.owner, direction: g.twoWay ? 'bidirectional' : 'inbound' }, userId);
  }
  const summary = { industry: d.industry, requiredFields: d.requiredFields, integrations: d.integrations, migration: d.migration };
  await db.query(`UPDATE tenant_config SET onboarding = $2, updated_at = NOW() WHERE tenant_id = $1`, [tid(), JSON.stringify({ completed_at: new Date().toISOString(), summary })]);
  await db.query(`UPDATE onboarding_sessions SET status = 'completed', completed_at = NOW(), updated_at = NOW() WHERE id = $1`, [id]);
  await db.query(`INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details, tenant_id) VALUES ($1,'onboarding_completed','settings',$2,$3,$4)`, [userId, id, `Onboarding completed (${d.industry}).`, tid()]).catch(() => {});
  return status(id);
}
