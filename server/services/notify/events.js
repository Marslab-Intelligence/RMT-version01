// What can be notified, who is it for, and the default wording. Tenants can edit the wording; users choose channels.
export const EVENTS = {
  approval_requested: { label: 'Approval needed', audience: 'Approvers', defaults: { inapp: true, email: true }, type: 'warning', vars: ['client', 'rule', 'stage', 'value', 'requester'],
    inapp: { subject: 'Approval needed: {{client}}', body: '{{rule}} — {{stage}} (value {{value}}), requested by {{requester}}.' },
    email: { subject: 'Approval needed: {{client}}', body: '<p><b>{{requester}}</b> asked to move <b>{{client}}</b> to “{{stage}}”.</p><p>Rule: {{rule}}. Value: {{value}}.</p>' },
    chat: { body: '⏳ Approval needed for {{client}} — {{rule}} ({{value}}).' } },
  approval_decided: { label: 'Approval decision', audience: 'Requester', defaults: { inapp: true, email: true }, type: 'info', vars: ['client', 'decision', 'note'],
    inapp: { subject: 'Approval {{decision}}: {{client}}', body: '{{note}}' },
    email: { subject: 'Approval {{decision}}: {{client}}', body: '<p>Your request for <b>{{client}}</b> was <b>{{decision}}</b>.</p><p>{{note}}</p>' },
    chat: { body: 'Approval {{decision}} for {{client}}.' } },
  new_action: { label: 'New action assigned to me', audience: 'Action owner', defaults: { inapp: true, email: false }, type: 'warning', vars: ['client', 'action', 'reason', 'due', 'priority'],
    inapp: { subject: 'Action: {{action}}', body: '{{client}} — {{reason}} (due {{due}})' },
    email: { subject: 'Action for {{client}}: {{action}}', body: '<p><b>{{action}}</b> ({{priority}})</p><p>{{client}} — {{reason}}</p><p>Due: {{due}}</p>' },
    chat: { body: '📌 {{action}} — {{client}} (due {{due}})' } },
  action_overdue: { label: 'Action overdue', audience: 'Action owner', defaults: { inapp: true, email: true }, digest: 'daily', type: 'error', vars: ['client', 'action', 'due'],
    inapp: { subject: 'Overdue: {{action}}', body: '{{client}} — was due {{due}}.' },
    email: { subject: 'Overdue: {{action}} ({{client}})', body: '<p><b>{{action}}</b> for {{client}} was due {{due}}.</p>' },
    chat: { body: '⏰ Overdue: {{action}} — {{client}}' } },
  critical_anomaly: { label: 'Critical anomaly found', audience: 'Admins', defaults: { inapp: true, email: true }, type: 'error', vars: ['client', 'title', 'unique_id'],
    inapp: { subject: 'Critical anomaly: {{title}}', body: '{{client}} ({{unique_id}})' },
    email: { subject: 'Critical anomaly: {{title}}', body: '<p><b>{{title}}</b></p><p>{{client}} ({{unique_id}}). Review it in Renewal Intelligence.</p>' },
    chat: { body: '🚨 {{title}} — {{client}} ({{unique_id}})' } },
  escalation: { label: 'Escalation', audience: 'Admins / owners', defaults: { inapp: true, email: true }, type: 'warning', vars: ['client', 'message', 'days'],
    inapp: { subject: 'Escalation: {{client}}', body: '{{message}} ({{days}} day(s) left)' },
    email: { subject: 'Escalation: {{client}}', body: '<p>{{message}}</p><p>{{client}} — {{days}} day(s) left.</p>' },
    chat: { body: '⚠️ {{client}}: {{message}} ({{days}} days left)' } },
  integration_failing: { label: 'An integration is failing', audience: 'Admins', defaults: { inapp: true, email: true }, type: 'error', vars: ['name', 'error'],
    inapp: { subject: 'Integration failing: {{name}}', body: '{{error}}' },
    email: { subject: 'Integration failing: {{name}}', body: '<p><b>{{name}}</b> has failed several times in a row.</p><p>{{error}}</p>' },
    chat: { body: '🔌 Integration “{{name}}” is failing: {{error}}' } },
  sync_conflict: { label: 'Data conflict needs a decision', audience: 'Admins', defaults: { inapp: true, email: false }, type: 'warning', vars: ['client', 'field', 'source'],
    inapp: { subject: 'Data conflict: {{client}}', body: '{{source}} and RMT disagree about {{field}}.' },
    email: { subject: 'Data conflict: {{client}}', body: '<p>{{source}} and RMT disagree about <b>{{field}}</b> for {{client}}.</p>' },
    chat: { body: '⚖️ {{source}} vs RMT on {{field}} — {{client}}' } },
  weekly_summary: { label: 'Weekly renewal summary', audience: 'Admins', defaults: { inapp: true, email: true }, digest: 'weekly', type: 'info', vars: ['headline', 'html'],
    inapp: { subject: 'Weekly summary', body: '{{headline}}' },
    email: { subject: 'Weekly renewal summary', body: '{{html}}' },
    chat: { body: '📊 {{headline}}' } },
};

export const CHANNELS = ['inapp', 'email', 'teams', 'slack'];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** {{var}} substitution. HTML templates get the values escaped, except variables ending in "html". */
export function render(tpl, vars, { html = false } = {}) {
  return String(tpl ?? '').replace(/\{\{(\w+)\}\}/g, (_, k) => { const v = vars[k] ?? ''; return html && !k.endsWith('html') ? esc(v) : String(v); });
}
