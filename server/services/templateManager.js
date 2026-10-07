import db from '../db.js';
import { DEFAULT_TIMELINE_STEPS } from './timelineService.js';

// Available template variables and their human-readable labels
export const STANDARD_VARIABLES = [
  { key: 'clientName', label: 'Client Contact / Company Name', sample: 'Acme Global Corp' },
  { key: 'serviceName', label: 'Service / License Name', sample: 'Enterprise Cloud Infrastructure' },
  { key: 'productName', label: 'Product / SKU Code', sample: 'AWS Cloud Hosting' },
  { key: 'description', label: 'Scope / Description', sample: 'Dedicated Production Cluster' },
  { key: 'renewalDate', label: 'Renewal Due Date', sample: '15/10/2026' },
  { key: 'daysRemaining', label: 'Days Left or Overdue', sample: '15' },
  { key: 'expiryPhrase', label: 'Expiry Wording (auto)', sample: 'expires in 15 days' },
  { key: 'noticeDeadline', label: 'Notice Deadline', sample: '01/10/2026' },
  { key: 'daysUntilNotice', label: 'Days Left To Give Notice', sample: '7' },
  { key: 'amount', label: 'Renewal Amount / Price', sample: '₹45,000' },
  { key: 'companyName', label: 'Our Organization Name', sample: 'MarsLab Technologies' },
  { key: 'senderName', label: 'Sender Display Name', sample: 'MarsLab Renewals Team' },
  { key: 'assignedUser', label: 'Assigned Specialist Name', sample: 'Ranjith Kumar' },
  { key: 'assignedEmail', label: 'Assigned Specialist Email', sample: 'ranjithkumar.v@marslab.work' },
  { key: 'paymentLink', label: 'Renewal / Payment Portal Link', sample: 'https://rmt.marslabintel.com/portal/demo-token' },
  { key: 'quotationNumber', label: 'Quotation / Reference #', sample: 'QT-2026-0891' },
  { key: 'actionUrl', label: 'Primary Call-To-Action URL', sample: 'https://rmt.marslabintel.com' },
  { key: 'actionText', label: 'Call-To-Action Button Label', sample: 'Review Renewal & Confirm' }
];

export const SAMPLE_VARIABLE_DATA = {
  clientName: 'Acme Global Corp',
  serviceName: 'Enterprise Cloud Infrastructure',
  productName: 'AWS Cloud Hosting',
  description: 'Dedicated Production Cluster (High Availability)',
  renewalDate: '15/10/2026',
  daysRemaining: '15',
  expiryPhrase: 'expires in 15 days',
  noticeDeadline: '01/10/2026',
  daysUntilNotice: '7',
  amount: '₹45,000',
  companyName: 'MarsLab Technologies',
  senderName: 'MarsLab Renewals Team',
  assignedUser: 'Ranjith Kumar',
  assignedEmail: 'ranjithkumar.v@marslab.work',
  paymentLink: 'http://localhost:3001/portal/demo-sample',
  quotationNumber: 'QT-2026-0891',
  actionUrl: 'http://localhost:3001',
  actionText: 'Review Renewal & Confirm'
};

/**
 * Compiles visual styling settings (Logo, letter font size & alignment, colors) into clean responsive email HTML.
 */
export function buildEmailHtmlFromDesign({
  letterContent = '',
  logoUrl = '',
  logoSize = 'medium',
  logoPosition = 'left',
  fontFamily = 'sans',
  fontSize = '14px',
  textAlign = 'left',
  accentColor = '#6366f1',
  category = 'client_outbound',
  title = '',
  subtitle = '',
  paymentLink = '{{paymentLink}}',
  actionText = 'Proceed with Renewal',
  showSummaryBox = true,
}) {
  const fontFamilies = {
    sans: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    serif: "Georgia, Cambria, 'Times New Roman', Times, serif",
    mono: "'SF Mono', Consolas, 'Liberation Mono', Menlo, Courier, monospace",
    outfit: "'Outfit', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  };
  const selectedFont = fontFamilies[fontFamily] || fontFamilies.sans;

  const logoHeights = {
    small: '32px',
    medium: '46px',
    large: '60px',
    banner: '75px',
  };
  const logoH = logoHeights[logoSize] || '46px';

  const logoAlignStyle = logoPosition === 'center' ? 'text-align: center;' : logoPosition === 'right' ? 'text-align: right;' : 'text-align: left;';

  let formattedBody = letterContent || '';
  if (!formattedBody.includes('<p>') && !formattedBody.includes('<div>')) {
    formattedBody = formattedBody
      .split('\n\n')
      .map(p => `<p style="margin: 0 0 16px 0; line-height: 1.65;">${p.replace(/\n/g, '<br/>')}</p>`)
      .join('');
  }

  const logoBlock = logoUrl
    ? `<div style="padding: 24px 32px 16px 32px; ${logoAlignStyle} background: #ffffff;">
        <img src="${logoUrl}" alt="Company Logo" style="height: ${logoH}; max-width: 240px; object-fit: contain; display: inline-block;" />
      </div>`
    : '';

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title || 'Notification'}</title>
</head>
<body style="margin:0;padding:24px 12px;background:#f8fafc;font-family:${selectedFont};-webkit-font-smoothing:antialiased;">
  <div style="max-width:620px;margin:0 auto;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 12px 30px rgba(0,0,0,0.05);">
    ${logoBlock}
    <div style="background:linear-gradient(135deg, ${accentColor} 0%, ${accentColor}dd 100%);padding:28px 32px;color:#ffffff;">
      ${category === 'client_outbound' ? `<span style="background:rgba(255,255,255,0.22);padding:4px 10px;border-radius:100px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;display:inline-block;margin-bottom:8px;">Renewal Notice</span>` : ''}
      <h1 style="margin:0 0 6px 0;font-size:22px;font-weight:800;line-height:1.25;color:#ffffff;">${title || 'Service Notification'}</h1>
      ${subtitle ? `<p style="margin:0;font-size:13px;color:rgba(255,255,255,0.92);">${subtitle}</p>` : ''}
    </div>
    <div style="padding:32px;color:#1e293b;font-size:${fontSize || '14px'};line-height:1.65;text-align:${textAlign || 'left'};font-family:${selectedFont};">
      ${formattedBody}
      ${showSummaryBox && category === 'client_outbound' ? `
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid ${accentColor};border-radius:10px;padding:16px 20px;margin:24px 0;text-align:left;">
        <div style="font-size:11px;color:#64748b;text-transform:uppercase;font-weight:800;letter-spacing:0.5px;margin-bottom:10px;">Renewal Summary</div>
        <div style="display:flex;justify-content:space-between;margin-bottom:6px;font-size:13px;"><strong>Service:</strong> <span>{{serviceName}}</span></div>
        <div style="display:flex;justify-content:space-between;margin-bottom:6px;font-size:13px;"><strong>Expiry Date:</strong> <span>{{renewalDate}}</span></div>
        <div style="display:flex;justify-content:space-between;margin-bottom:6px;font-size:13px;"><strong>Days Remaining:</strong> <span>{{daysRemaining}} days</span></div>
        <div style="display:flex;justify-content:space-between;font-size:13px;"><strong>Renewal Value:</strong> <span style="font-weight:700;color:${accentColor};">{{amount}}</span></div>
      </div>
      <div style="text-align:center;margin:28px 0 20px 0;">
        <a href="${paymentLink}" style="background:${accentColor};color:#ffffff;text-decoration:none;padding:12px 28px;border-radius:10px;font-weight:700;font-size:14px;display:inline-block;box-shadow:0 4px 12px ${accentColor}40;">${actionText}</a>
      </div>` : ''}
    </div>
    <div style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:20px 32px;font-size:12px;color:#64748b;text-align:center;">
      <p style="margin:0 0 4px 0;">This email was sent by <strong>{{companyName}}</strong> via Renewal Management System.</p>
      <p style="margin:0;font-size:11px;color:#94a3b8;">If you believe this was sent in error, please contact your account manager directly at {{assignedEmail}}.</p>
    </div>
  </div>
</body>
</html>`;
}

// Built-in templates: Mandatory 5 Standard Renewal Stage Templates + Internal Department Alert + General Client Mail.
export const CLIENT_TEMPLATE_KEY = 'client_mail';
export const INTERNAL_TEMPLATE_KEY = 'internal_mail';
export const STAGE_30D_TEMPLATE_KEY = 'renewal_stage_30d';
export const STAGE_15D_TEMPLATE_KEY = 'renewal_stage_15d';
export const STAGE_7D_TEMPLATE_KEY = 'renewal_stage_7d';
export const STAGE_3D_TEMPLATE_KEY = 'renewal_stage_3d';
export const STAGE_0D_TEMPLATE_KEY = 'renewal_stage_0d';
export const STAGE_OVERDUE_TEMPLATE_KEY = 'renewal_stage_overdue';

export const DEFAULT_TEMPLATES = [
  {
    template_key: STAGE_30D_TEMPLATE_KEY,
    category: 'client_outbound',
    stage: '30 Days Before Expiry',
    days_before: 30,
    is_standard_renewal: true,
    name: '30-Day Advance Renewal Notice',
    description: 'Advance reminder sent 30 days prior to contract expiration for review, procurement planning, and early renewal.',
    subject: 'Advance Renewal Notice: Your {{serviceName}} expires in 30 days ({{renewalDate}})',
    letter_content: `Dear {{clientName}},

We hope you are having a productive month.

This is an advance courtesy reminder that your subscription for {{serviceName}} ({{productName}}) is scheduled for renewal on {{renewalDate}} (in {{daysRemaining}} days).

Contract Summary:
• Service: {{serviceName}}
• Subscription Code: {{description}}
• Current Period Expiry: {{renewalDate}}
• Renewal Value: {{amount}}

To ensure continuous and uninterrupted service, please review your renewal terms and let us know if any adjustments are needed. If you require a revised purchase order or customized quotation, our team is ready to provide it immediately.

Your dedicated renewal specialist: {{assignedUser}} ({{assignedEmail}}).

Warm regards,
{{companyName}}`,
    accent_color: '#0284c7',
    font_family: 'sans',
    font_size: '14px',
    text_align: 'left',
    logo_position: 'left',
    logo_size: 'medium',
    logo_url: '',
    cc_department_ids: [],
    cc_custom_emails: [],
    variables: ['clientName', 'serviceName', 'productName', 'renewalDate', 'daysRemaining', 'expiryPhrase', 'amount', 'companyName', 'assignedUser', 'assignedEmail', 'paymentLink']
  },
  {
    template_key: STAGE_15D_TEMPLATE_KEY,
    category: 'client_outbound',
    stage: '15 Days Before Expiry',
    days_before: 15,
    is_standard_renewal: true,
    name: '15-Day Follow-Up Reminder',
    description: 'Second follow-up reminder sent 15 days before expiration requesting contract renewal confirmation.',
    subject: 'Action Required: Confirm Renewal for {{serviceName}} ({{daysRemaining}} days remaining)',
    letter_content: `Dear {{clientName}},

We are following up regarding the upcoming renewal of your {{serviceName}} subscription, which expires in {{daysRemaining}} days on {{renewalDate}}.

Renewal Details:
• Product / Service: {{serviceName}}
• Expiry Date: {{renewalDate}}
• Renewal Investment: {{amount}}

Please confirm your renewal intention so our team can prepare your contract extension without downtime. You can quickly review and confirm using the link below:
{{paymentLink}}

If you have already processed payment or approved this internally, kindly reply with the confirmation details.

Best regards,
{{senderName}}
{{companyName}}`,
    accent_color: '#6366f1',
    font_family: 'sans',
    font_size: '14px',
    text_align: 'left',
    logo_position: 'left',
    logo_size: 'medium',
    logo_url: '',
    cc_department_ids: [],
    cc_custom_emails: [],
    variables: ['clientName', 'serviceName', 'renewalDate', 'daysRemaining', 'expiryPhrase', 'amount', 'companyName', 'assignedUser', 'assignedEmail', 'paymentLink']
  },
  {
    template_key: STAGE_7D_TEMPLATE_KEY,
    category: 'client_outbound',
    stage: '7 Days Before Expiry',
    days_before: 7,
    is_standard_renewal: true,
    name: '7-Day Urgent Renewal Notice',
    description: 'High-priority alert sent 7 days before expiry to avoid impending service suspension.',
    subject: 'Urgent Attention: Your {{serviceName}} expires in 7 days ({{renewalDate}})',
    letter_content: `Dear {{clientName}},

This is an urgent reminder that your contract for {{serviceName}} is set to expire in 7 days on {{renewalDate}}.

Critical Information:
• Service Affected: {{serviceName}}
• Scheduled Termination: {{renewalDate}}
• Total Amount Due: {{amount}}

To avoid automatic license deactivation and ensure uninterrupted operations, please confirm your renewal today.

Confirm your renewal now:
{{paymentLink}}

If you require emergency assistance, please contact {{assignedUser}} directly at {{assignedEmail}}.

Sincerely,
{{companyName}} Renewals Operations`,
    accent_color: '#d97706',
    font_family: 'sans',
    font_size: '14px',
    text_align: 'left',
    logo_position: 'left',
    logo_size: 'medium',
    logo_url: '',
    cc_department_ids: [],
    cc_custom_emails: [],
    variables: ['clientName', 'serviceName', 'renewalDate', 'daysRemaining', 'amount', 'companyName', 'assignedUser', 'assignedEmail', 'paymentLink']
  },
  {
    template_key: STAGE_3D_TEMPLATE_KEY,
    category: 'client_outbound',
    stage: '3 Days Before Expiry',
    days_before: 3,
    is_standard_renewal: true,
    name: '3-Day Final Call Notice',
    description: 'High-urgency final call reminder sent 3 days before contract expiration with priority escalation.',
    subject: 'Final Call: Your {{serviceName}} expires in 3 days ({{renewalDate}})',
    letter_content: `Dear {{clientName}},

This is a FINAL REMINDER that your subscription for {{serviceName}} is scheduled to expire in 3 days on {{renewalDate}}.

Subscription Details:
• Service / License: {{serviceName}}
• Expiration Date: {{renewalDate}} (3 days remaining)
• Total Due: {{amount}}

To prevent immediate service interruption and retain continuous operations, please confirm your renewal today.

Confirm Renewal Now:
{{paymentLink}}

If you require urgent assistance or invoice adjustments, please contact {{assignedUser}} immediately at {{assignedEmail}}.

Sincerely,
{{companyName}} Renewals Team`,
    accent_color: '#ea580c',
    font_family: 'sans',
    font_size: '14px',
    text_align: 'left',
    logo_position: 'left',
    logo_size: 'medium',
    logo_url: '',
    cc_department_ids: [],
    cc_custom_emails: [],
    variables: ['clientName', 'serviceName', 'renewalDate', 'daysRemaining', 'amount', 'companyName', 'assignedUser', 'assignedEmail', 'paymentLink']
  },
  {
    template_key: STAGE_0D_TEMPLATE_KEY,
    category: 'client_outbound',
    stage: 'Day of Expiry (0 Days)',
    days_before: 0,
    is_standard_renewal: true,
    name: 'Day of Expiration / Final Notice',
    description: 'Critical final notice sent on the exact day of contract expiration.',
    subject: 'Final Notice: {{serviceName}} expires today ({{renewalDate}}) - Action Needed',
    letter_content: `Dear {{clientName}},

Please be advised that your subscription for {{serviceName}} expires TODAY, {{renewalDate}}.

Immediate action is required to prevent license deactivation and service disruptions:
• Service: {{serviceName}}
• Contract Value: {{amount}}
• Status: Due Today

Please authorize the renewal or complete verification immediately via the secure portal:
{{paymentLink}}

Thank you for your prompt attention to this matter.

Regards,
{{companyName}}`,
    accent_color: '#dc2626',
    font_family: 'sans',
    font_size: '14px',
    text_align: 'left',
    logo_position: 'left',
    logo_size: 'medium',
    logo_url: '',
    cc_department_ids: [],
    cc_custom_emails: [],
    variables: ['clientName', 'serviceName', 'renewalDate', 'amount', 'companyName', 'assignedUser', 'assignedEmail', 'paymentLink']
  },
  {
    template_key: STAGE_OVERDUE_TEMPLATE_KEY,
    category: 'client_outbound',
    stage: 'Expired / Grace Period',
    days_before: -1,
    is_standard_renewal: false,
    name: 'Overdue & Grace Period Notice',
    description: 'Sent immediately after contract expiration while grace period remains active before hard cutoff.',
    subject: 'Service Expired: Grace period active for {{serviceName}} - Immediate action required',
    letter_content: `Dear {{clientName}},

Your {{serviceName}} subscription expired on {{renewalDate}} and is currently in a temporary grace period.

Account Status:
• Service: {{serviceName}}
• Expiry Date: {{renewalDate}} ({{expiryPhrase}})
• Outstanding Amount: {{amount}}

Your services remain temporarily accessible during this grace window, but will be subject to suspension if renewal confirmation is not received promptly.

Reactivate / Settle Renewal:
{{paymentLink}}

If you have questions or have already remitted payment, please reply to this email immediately.

Support Team,
{{companyName}}`,
    accent_color: '#7c3aed',
    font_family: 'sans',
    font_size: '14px',
    text_align: 'left',
    logo_position: 'left',
    logo_size: 'medium',
    logo_url: '',
    cc_department_ids: [],
    cc_custom_emails: [],
    variables: ['clientName', 'serviceName', 'renewalDate', 'expiryPhrase', 'amount', 'companyName', 'assignedUser', 'assignedEmail', 'paymentLink']
  },
  {
    template_key: INTERNAL_TEMPLATE_KEY,
    category: 'internal_alert',
    stage: 'Internal Notice Window',
    is_standard_renewal: false,
    name: 'Internal Notice-Window Alert',
    description: 'Every email sent to your own team (the renewal\'s department): notice-window alerts before a vendor notice deadline.',
    subject: '[Notice Window] {{clientName}} – {{serviceName}}: act by {{noticeDeadline}} ({{daysUntilNotice}}d left)',
    letter_content: `Hello team,

The notice window for the renewal below is closing:

Client: {{clientName}}
Service: {{serviceName}}
Expiry Date: {{renewalDate}}
Notice Deadline: {{noticeDeadline}} ({{daysUntilNotice}} days left)

Please decide now whether to renew, renegotiate or cancel with the vendor, and update the renewal in RMT.`,
    accent_color: '#2563eb',
    font_family: 'sans',
    font_size: '14px',
    text_align: 'left',
    logo_position: 'left',
    logo_size: 'medium',
    logo_url: '',
    cc_department_ids: [],
    cc_custom_emails: [],
    variables: ['clientName', 'serviceName', 'renewalDate', 'noticeDeadline', 'daysUntilNotice', 'amount', 'companyName']
  },
  {
    template_key: CLIENT_TEMPLATE_KEY,
    category: 'client_outbound',
    stage: 'General Client Reminder',
    is_standard_renewal: false,
    name: 'General Client Mail (Base)',
    description: 'Base default email template used as universal fallback for client notifications and reminders.',
    subject: 'Renewal Notice: Your {{serviceName}} {{expiryPhrase}} ({{renewalDate}})',
    letter_content: `Dear {{clientName}},

This is a reminder that your subscription for {{serviceName}} ({{productName}}) {{expiryPhrase}}, on {{renewalDate}}.

To avoid any disruption to your services, please confirm your renewal. If you need a revised purchase order or a customised quotation, our team is ready to help.

If payment has already been made, please reply with the remittance details.

Your contact: {{assignedUser}} ({{assignedEmail}})

Warm regards,
{{companyName}}`,
    accent_color: '#0284c7',
    font_family: 'sans',
    font_size: '14px',
    text_align: 'left',
    logo_position: 'left',
    logo_size: 'medium',
    logo_url: '',
    cc_department_ids: [],
    cc_custom_emails: [],
    variables: ['clientName', 'serviceName', 'productName', 'renewalDate', 'daysRemaining', 'expiryPhrase', 'amount', 'companyName', 'assignedUser', 'assignedEmail', 'paymentLink']
  }
];

/** Any template key maps onto one of the standard templates or preserves custom keys. */
export function normalizeTemplateKey(key) {
  if (!key) return CLIENT_TEMPLATE_KEY;
  if (DEFAULT_TEMPLATES.some(t => t.template_key === key)) return key;
  if (key.includes('30')) return STAGE_30D_TEMPLATE_KEY;
  if (key.includes('15')) return STAGE_15D_TEMPLATE_KEY;
  if (key.includes('7')) return STAGE_7D_TEMPLATE_KEY;
  if (key.includes('3')) return STAGE_3D_TEMPLATE_KEY;
  if (key.includes('0') || key.includes('due') || key.includes('today')) return STAGE_0D_TEMPLATE_KEY;
  if (key.includes('overdue') || key.includes('grace')) return STAGE_OVERDUE_TEMPLATE_KEY;
  if (key.startsWith('internal')) return INTERNAL_TEMPLATE_KEY;
  return key; // return custom key as-is
}

/** Wording for {{expiryPhrase}} given days until (negative = past) the renewal date. */
export function expiryPhraseFor(daysLeft) {
  const d = Number(daysLeft);
  if (!Number.isFinite(d)) return 'is due for renewal';
  if (d === 0) return 'expires today';
  if (d === 1) return 'expires tomorrow';
  if (d > 1) return `expires in ${d} days`;
  return `expired ${Math.abs(d)} day${Math.abs(d) === 1 ? '' : 's'} ago`;
}

// Attach generated body_html to defaults
DEFAULT_TEMPLATES.forEach(tpl => {
  if (!tpl.body_html) {
    tpl.body_html = buildEmailHtmlFromDesign({
      letterContent: tpl.letter_content,
      logoUrl: tpl.logo_url,
      logoSize: tpl.logo_size,
      logoPosition: tpl.logo_position,
      fontFamily: tpl.font_family,
      fontSize: tpl.font_size,
      textAlign: tpl.text_align,
      accentColor: tpl.accent_color,
      category: tpl.category,
      title: tpl.name,
      subtitle: tpl.subject,
    });
  }
});

/**
 * Dynamically generates a dedicated standard email template for any custom timeline milestone.
 */
export function generateTemplateForMilestone(daysBefore, label = '') {
  const d = Number(daysBefore) || 0;
  const existingDef = DEFAULT_TEMPLATES.find(t => t.days_before === d || t.template_key === `renewal_stage_${d}d`);
  if (existingDef) return { ...existingDef };

  const key = d === 0 ? STAGE_0D_TEMPLATE_KEY : `renewal_stage_${d}d`;
  const accent = d > 20 ? '#0284c7' : d > 10 ? '#6366f1' : d > 5 ? '#d97706' : d > 1 ? '#ea580c' : '#dc2626';
  const stageName = d === 0 ? 'Day of Expiry (0 Days)' : `${d} Days Before Expiry`;
  const tplName = label || (d === 0 ? 'Day of Expiration / Final Notice' : `${d}-Day Renewal Notice`);
  const subject = d === 0
    ? 'Final Notice: {{serviceName}} expires today ({{renewalDate}}) - Action Needed'
    : `Renewal Notice: Your {{serviceName}} expires in ${d} days ({{renewalDate}})`;

  const letterContent = `Dear {{clientName}},

This is an automated courtesy reminder that your subscription for {{serviceName}} ({{productName}}) is scheduled for renewal in ${d} days on {{renewalDate}}.

Subscription Summary:
• Service: {{serviceName}}
• Current Period Expiry: {{renewalDate}}
• Days Remaining: {{daysRemaining}} days
• Renewal Investment: {{amount}}

To ensure uninterrupted service and smooth continuity, please confirm your renewal today.

Confirm Renewal:
{{paymentLink}}

Your dedicated renewals specialist: {{assignedUser}} ({{assignedEmail}}).

Warm regards,
{{companyName}}`;

  const tpl = {
    template_key: key,
    category: 'client_outbound',
    stage: stageName,
    days_before: d,
    is_standard_renewal: true,
    name: tplName,
    description: `Automated reminder sent ${d} days prior to contract expiration matching your Renewal Timeline.`,
    subject,
    letter_content: letterContent,
    accent_color: accent,
    font_family: 'sans',
    font_size: '14px',
    text_align: 'left',
    logo_position: 'left',
    logo_size: 'medium',
    logo_url: '',
    cc_department_ids: [],
    cc_custom_emails: [],
    variables: ['clientName', 'serviceName', 'productName', 'renewalDate', 'daysRemaining', 'expiryPhrase', 'amount', 'companyName', 'assignedUser', 'assignedEmail', 'paymentLink']
  };

  tpl.body_html = buildEmailHtmlFromDesign({
    letterContent: tpl.letter_content,
    logoUrl: tpl.logo_url,
    logoSize: tpl.logo_size,
    logoPosition: tpl.logo_position,
    fontFamily: tpl.font_family,
    fontSize: tpl.font_size,
    textAlign: tpl.text_align,
    accentColor: tpl.accent_color,
    category: tpl.category,
    title: tpl.name,
    subtitle: tpl.subject,
  });

  return tpl;
}

/**
 * Resolve department CC user emails for a given template.
 */
export async function resolveTemplateCC(template, tenantId = null) {
  if (!template) return { ccEmails: [], ccDisplay: '' };

  const deptIds = Array.isArray(template.cc_department_ids) ? template.cc_department_ids : [];
  const customEmails = Array.isArray(template.cc_custom_emails) ? template.cc_custom_emails : [];

  let deptEmails = [];
  let deptInfo = [];
  if (deptIds.length > 0) {
    try {
      const { rows: users } = await db.query(
        `SELECT u.email, d.name as dept_name 
         FROM users u
         JOIN departments d ON u.department_id = d.id
         WHERE u.department_id = ANY($1) 
           AND u.email IS NOT NULL 
           AND u.email != ''`,
        [deptIds]
      );
      deptEmails = users.map(u => u.email).filter(Boolean);
      const deptMap = {};
      users.forEach(u => {
        if (!deptMap[u.dept_name]) deptMap[u.dept_name] = [];
        deptMap[u.dept_name].push(u.email);
      });
      deptInfo = Object.entries(deptMap).map(([dept, ems]) => `${dept} (${ems.length} users: ${ems.join(', ')})`);
    } catch (err) {
      console.error('Failed to resolve department CC users:', err);
    }
  }

  const allEmails = [...new Set([...deptEmails, ...customEmails])].filter(Boolean);
  const displayParts = [];
  if (deptInfo.length > 0) {
    displayParts.push(deptInfo.join('; '));
  }
  if (customEmails.length > 0) {
    displayParts.push(`Custom: ${customEmails.join(', ')}`);
  }

  return {
    ccEmails: allEmails,
    ccDisplay: displayParts.join(' | ') || (allEmails.length > 0 ? allEmails.join(', ') : '')
  };
}

/**
 * Get all available templates for a tenant:
 * Dynamically includes dedicated templates for each reminder milestone configured in the tenant's Renewal Timeline,
 * plus internal alert, universal client mail, and overdue grace notice.
 */
export async function getAllTemplates(tenantId) {
  let customTemplates = [];
  if (tenantId) {
    try {
      const { rows } = await db.query(
        `SELECT * FROM marslab_schema.tenant_email_templates WHERE tenant_id = $1 ORDER BY created_at ASC`,
        [tenantId]
      );
      customTemplates = rows;
    } catch (err) {
      console.error('Failed to fetch custom templates from database:', err);
    }
  }

  const customMap = new Map();
  customTemplates.forEach(t => customMap.set(t.template_key, t));

  // 1. Resolve active timeline milestones for this tenant
  let timelineSteps = DEFAULT_TIMELINE_STEPS;
  if (tenantId) {
    try {
      const { rows: tRows } = await db.query(
        `SELECT steps FROM reminder_timelines 
         WHERE tenant_id = $1 AND is_active = TRUE 
         ORDER BY 
           CASE scope_type 
             WHEN 'tenant' THEN 1 
             WHEN 'department' THEN 2 
             ELSE 3 
           END,
           updated_at DESC LIMIT 1`,
        [tenantId]
      );
      if (tRows.length > 0 && Array.isArray(tRows[0].steps) && tRows[0].steps.length > 0) {
        timelineSteps = tRows[0].steps;
      }
    } catch (err) {
      console.error('Failed to fetch reminder timeline for templates:', err);
    }
  }

  // 2. Build standard renewal milestone templates strictly matching each timeline milestone
  const standardMilestoneTemplates = timelineSteps.map(step => {
    const days = Number(step.days_before);
    let baseTpl = DEFAULT_TEMPLATES.find(d => d.days_before === days && d.is_standard_renewal);
    if (!baseTpl && step.template) {
      baseTpl = DEFAULT_TEMPLATES.find(d => d.template_key === step.template);
    }
    if (!baseTpl) {
      baseTpl = generateTemplateForMilestone(days, step.label);
    } else {
      baseTpl = { ...baseTpl };
    }

    baseTpl.is_standard_renewal = true;
    baseTpl.days_before = days;
    baseTpl.timeline_step_id = step.id;
    if (step.label) {
      baseTpl.timeline_label = step.label;
    }
    return baseTpl;
  });

  // 3. Other non-timeline built-in templates (Internal alert, universal client mail, overdue grace notice)
  const otherBuiltins = DEFAULT_TEMPLATES.filter(d => !d.is_standard_renewal);

  // 4. Combine timeline milestone templates + other built-ins
  const allBaseTemplates = [...standardMilestoneTemplates, ...otherBuiltins];

  // 5. Merge default templates with tenant customized overrides
  const result = allBaseTemplates.map(def => {
    const custom = customMap.get(def.template_key);
    if (custom) {
      return {
        ...def,
        ...custom,
        days_before: def.days_before,
        timeline_step_id: def.timeline_step_id,
        timeline_label: def.timeline_label,
        stage: def.stage || custom.stage || 'Standard Stage',
        is_standard_renewal: Boolean(def.is_standard_renewal),
        letter_content: custom.letter_content || def.letter_content,
        logo_url: custom.logo_url ?? def.logo_url,
        logo_size: custom.logo_size ?? def.logo_size,
        logo_position: custom.logo_position ?? def.logo_position,
        font_family: custom.font_family ?? def.font_family,
        font_size: custom.font_size ?? def.font_size,
        text_align: custom.text_align ?? def.text_align,
        accent_color: custom.accent_color ?? def.accent_color,
        cc_department_ids: custom.cc_department_ids ?? def.cc_department_ids,
        cc_custom_emails: custom.cc_custom_emails ?? def.cc_custom_emails,
        is_customized: true,
        is_default: true,
        is_custom: false
      };
    }
    return {
      ...def,
      stage: def.stage || 'Standard Stage',
      is_standard_renewal: Boolean(def.is_standard_renewal),
      is_customized: false,
      is_default: true,
      is_custom: false
    };
  });

  // 6. Append user-created custom templates
  const baseKeys = new Set(allBaseTemplates.map(d => d.template_key));
  customTemplates.forEach(t => {
    if (!baseKeys.has(t.template_key)) {
      result.push({
        ...t,
        stage: t.stage || 'Custom / On-Demand',
        is_standard_renewal: false,
        is_customized: true,
        is_default: false,
        is_custom: true
      });
    }
  });

  return result;
}

/**
 * Get a single template by key for a tenant
 */
export async function getTemplate(tenantId, templateKey) {
  let defaultTpl = DEFAULT_TEMPLATES.find(d => d.template_key === templateKey);
  if (!defaultTpl) {
    const m = String(templateKey).match(/^renewal_stage_(\d+)d$/);
    if (m) {
      defaultTpl = generateTemplateForMilestone(Number(m[1]));
    }
  }

  if (tenantId) {
    try {
      const { rows } = await db.query(
        `SELECT * FROM marslab_schema.tenant_email_templates WHERE tenant_id = $1 AND template_key = $2`,
        [tenantId, templateKey]
      );
      if (rows.length > 0) {
        const custom = rows[0];
        return {
          ...(defaultTpl || {}),
          ...custom,
          stage: defaultTpl?.stage || custom.stage || 'Custom / On-Demand',
          is_standard_renewal: Boolean(defaultTpl?.is_standard_renewal),
          letter_content: custom.letter_content || defaultTpl?.letter_content || '',
          logo_url: custom.logo_url ?? defaultTpl?.logo_url ?? '',
          logo_size: custom.logo_size ?? defaultTpl?.logo_size ?? 'medium',
          logo_position: custom.logo_position ?? defaultTpl?.logo_position ?? 'left',
          font_family: custom.font_family ?? defaultTpl?.font_family ?? 'sans',
          font_size: custom.font_size ?? defaultTpl?.font_size ?? '14px',
          text_align: custom.text_align ?? defaultTpl?.text_align ?? 'left',
          accent_color: custom.accent_color ?? defaultTpl?.accent_color ?? '#6366f1',
          cc_department_ids: custom.cc_department_ids ?? defaultTpl?.cc_department_ids ?? [],
          cc_custom_emails: custom.cc_custom_emails ?? defaultTpl?.cc_custom_emails ?? [],
          is_customized: true,
          is_default: Boolean(defaultTpl),
          is_custom: !defaultTpl
        };
      }
    } catch (err) {
      console.error('Failed to get template:', err);
    }
  }

  if (defaultTpl) {
    return {
      ...defaultTpl,
      is_customized: false,
      is_default: true,
      is_custom: false,
      stage: defaultTpl.stage || 'Standard Stage',
      is_standard_renewal: Boolean(defaultTpl.is_standard_renewal),
    };
  }

  const normKey = normalizeTemplateKey(templateKey);
  if (normKey !== templateKey) {
    return getTemplate(tenantId, normKey);
  }

  return null;
}

/**
 * Save or update a tenant's template customization
 */
export async function saveTemplate(tenantId, templateData) {
  const {
    template_key,
    category = 'client_outbound',
    name,
    description = '',
    subject,
    body_html,
    letter_content = '',
    logo_url = '',
    logo_size = 'medium',
    logo_position = 'left',
    font_family = 'sans',
    font_size = '14px',
    text_align = 'left',
    accent_color = '#6366f1',
    cc_department_ids = [],
    cc_custom_emails = [],
    variables = [],
    is_active = true,
    is_custom = false
  } = templateData;

  const finalHtml = body_html || buildEmailHtmlFromDesign({
    letterContent: letter_content,
    logoUrl: logo_url,
    logoSize: logo_size,
    logoPosition: logo_position,
    fontFamily: font_family,
    fontSize: font_size,
    textAlign: text_align,
    accentColor: accent_color,
    category,
    title: name,
    subtitle: subject,
  });

  const { rows } = await db.query(
    `INSERT INTO marslab_schema.tenant_email_templates
       (tenant_id, template_key, category, name, description, subject, body_html, letter_content,
        logo_url, logo_size, logo_position, font_family, font_size, text_align, accent_color,
        cc_department_ids, cc_custom_emails, variables, is_active, is_custom, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, CURRENT_TIMESTAMP)
     ON CONFLICT (tenant_id, template_key) DO UPDATE SET
       name = EXCLUDED.name,
       category = EXCLUDED.category,
       description = EXCLUDED.description,
       subject = EXCLUDED.subject,
       body_html = EXCLUDED.body_html,
       letter_content = EXCLUDED.letter_content,
       logo_url = EXCLUDED.logo_url,
       logo_size = EXCLUDED.logo_size,
       logo_position = EXCLUDED.logo_position,
       font_family = EXCLUDED.font_family,
       font_size = EXCLUDED.font_size,
       text_align = EXCLUDED.text_align,
       accent_color = EXCLUDED.accent_color,
       cc_department_ids = EXCLUDED.cc_department_ids,
       cc_custom_emails = EXCLUDED.cc_custom_emails,
       variables = EXCLUDED.variables,
       is_active = EXCLUDED.is_active,
       updated_at = CURRENT_TIMESTAMP
     RETURNING *`,
    [
      tenantId, template_key, category, name, description, subject, finalHtml, letter_content,
      logo_url, logo_size, logo_position, font_family, font_size, text_align, accent_color,
      JSON.stringify(cc_department_ids), JSON.stringify(cc_custom_emails), JSON.stringify(variables),
      is_active, is_custom
    ]
  );

  return rows[0];
}

/**
 * Reset template to default or delete custom template
 */
export async function deleteTemplate(tenantId, templateKey) {
  const isDefault = DEFAULT_TEMPLATES.some(d => d.template_key === templateKey) || /^renewal_stage_\d+d$/.test(templateKey);
  const { rowCount } = await db.query(
    `DELETE FROM marslab_schema.tenant_email_templates WHERE tenant_id = $1 AND template_key = $2`,
    [tenantId, templateKey]
  );
  return { deleted: rowCount > 0, isDefault };
}

/**
 * Replace {{variable}} tags in a string with values from an object (supports camelCase and snake_case)
 */
export function interpolateVariables(templateStr, data = {}) {
  if (!templateStr) return '';
  return templateStr.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key) => {
    if (data[key] !== undefined && data[key] !== null) return String(data[key]);
    const camel = key.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
    if (data[camel] !== undefined && data[camel] !== null) return String(data[camel]);
    const snake = key.replace(/([A-Z])/g, '_$1').toLowerCase();
    if (data[snake] !== undefined && data[snake] !== null) return String(data[snake]);
    return match;
  });
}

/**
 * Resolve an email template with live variable values and CC recipients
 */
export async function resolveEmailTemplate(templateKey, data = {}, tenantId = null) {
  const tpl = await getTemplate(tenantId, templateKey);
  if (!tpl) return null;

  const mergedData = { ...SAMPLE_VARIABLE_DATA, ...data };
  const subject = interpolateVariables(tpl.subject, mergedData);
  const html = interpolateVariables(tpl.body_html, mergedData);

  const { ccEmails, ccDisplay } = await resolveTemplateCC(tpl, tenantId);

  return { subject, html, template: tpl, ccEmails, ccDisplay };
}
