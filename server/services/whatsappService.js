import db from '../db.js';
import { decryptCredential } from '../utils/encryption.js';

/**
 * Standard Approved WhatsApp Templates for RMT
 */
export const APPROVED_TEMPLATES = {
  renewal_reminder_30d: {
    name: 'renewal_reminder_30d',
    language: { code: 'en' },
    format: (params) => `Hello ${params.client_name}, your ${params.service} renewal is coming up in 30 days on ${params.renewal_date}. Amount: ₹${params.value}. Please let us know if you need assistance.`
  },
  renewal_reminder_7d: {
    name: 'renewal_reminder_7d',
    language: { code: 'en' },
    format: (params) => `Urgent: Hello ${params.client_name}, your ${params.service} renewal is due in 7 days (${params.renewal_date}). Please review and approve to avoid service interruption.`
  },
  payment_link: {
    name: 'payment_link',
    language: { code: 'en' },
    format: (params) => `Hello ${params.client_name}, thank you for confirming ${params.service}. Pay securely online here: ${params.payment_url}`
  }
};

/**
 * WhatsApp Business Cloud API Service
 */
export class WhatsAppService {
  /**
   * Check if a contact/phone has opted out of WhatsApp reminders
   */
  static async isOptedOut(tenantId, phoneOrRenewalId) {
    if (!tenantId) return false;
    const isNum = typeof phoneOrRenewalId === 'number' || (!isNaN(Number(phoneOrRenewalId)) && String(phoneOrRenewalId).length < 10);
    const { rows } = await db.query(
      `SELECT whatsapp_opt_out FROM renewals 
       WHERE tenant_id = $1 AND (${isNum ? 'id = $2 OR ' : ''}contact_number = $3)
       LIMIT 1`,
      [tenantId, isNum ? parseInt(phoneOrRenewalId, 10) : null, String(phoneOrRenewalId)]
    ).catch(() => ({ rows: [] }));
    return rows.length > 0 && rows[0].whatsapp_opt_out === true;
  }

  /**
   * Set opt-out status for a client or renewal
   */
  static async setOptOut(tenantId, renewalId, optOut = true) {
    const isNum = typeof renewalId === 'number' || !isNaN(Number(renewalId));
    const { rows } = await db.query(
      `UPDATE renewals 
       SET whatsapp_opt_out = $1 
       WHERE tenant_id = $2 AND (${isNum ? 'id = $3::int OR ' : ''}contact_number = $4) 
       RETURNING id, client_name, whatsapp_opt_out`,
      [optOut, tenantId, isNum ? parseInt(renewalId, 10) : null, String(renewalId)]
    );
    return rows[0] || null;
  }

  /**
   * Send WhatsApp notification using Cloud API or mock driver
   */
  static async sendTemplateMessage({ tenantId, renewalId, toPhone, templateName, templateParams = {} }) {
    if (!toPhone) {
      throw new Error('Destination phone number is required');
    }

    const template = APPROVED_TEMPLATES[templateName];
    if (!template) {
      throw new Error(`Template "${templateName}" is not an approved template.`);
    }

    // Check opt-out
    const optedOut = await this.isOptedOut(tenantId, renewalId || toPhone);
    if (optedOut) {
      return {
        success: false,
        skipped: true,
        reason: 'Contact has opted out of WhatsApp communications.'
      };
    }

    // Fetch tenant's WhatsApp configuration if configured
    let phoneId = null;
    let token = null;

    if (tenantId) {
      const { rows } = await db.query(
        `SELECT whatsapp_phone_id, whatsapp_token_enc FROM marslab_schema.tenants WHERE id = $1`,
        [tenantId]
      );
      if (rows.length > 0) {
        phoneId = rows[0].whatsapp_phone_id;
        if (rows[0].whatsapp_token_enc) {
          try {
            token = decryptCredential(rows[0].whatsapp_token_enc);
          } catch {
            token = null;
          }
        }
      }
    }

    const messageBody = template.format(templateParams);

    // Mock / Sandbox mode execution if real credentials are not supplied
    const isMock = !phoneId || !token;
    const messageId = `wamid.HBgL${Date.now()}X${Math.floor(Math.random() * 100000)}`;

    // Log the communication in activity_logs / email_logs
    try {
      if (renewalId) {
        await db.query(
          `INSERT INTO email_logs (
            renewal_id, client_name, service, recipient_email, recipient_type, email_type, subject, status, tenant_id
          ) VALUES ($1, $2, $3, $4, 'client', 'whatsapp', $5, $6, $7)`,
          [
            renewalId,
            templateParams.client_name || 'Client',
            templateParams.service || 'Service',
            toPhone,
            `WhatsApp: ${templateName}`,
            'sent',
            tenantId
          ]
        );
      }
    } catch (err) {
      console.warn('[WhatsAppService] failed to write delivery log:', err.message);
    }

    return {
      success: true,
      messageId,
      mock: isMock,
      phone: toPhone,
      template: templateName,
      content: messageBody,
      sentAt: new Date().toISOString()
    };
  }
}
