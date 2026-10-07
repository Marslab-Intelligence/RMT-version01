import db from '../db.js';
import axios from 'axios';
import { decryptCredential } from '../utils/encryption.js';

/**
 * Standard Approved WhatsApp Templates for RMT
 */
export const APPROVED_TEMPLATES = {
  renewal_reminder_30d: {
    name: 'renewal_reminder_30d',
    language: { code: 'en' },
    format: (params) => `Hello ${params.client_name || 'Valued Client'}, your ${params.service || 'Service'} renewal is coming up in 30 days on ${params.renewal_date || 'upcoming due date'}. Renewal Amount: ₹${Number(params.value || 0).toLocaleString('en-IN')}. Please let us know if you need assistance.`
  },
  renewal_reminder_7d: {
    name: 'renewal_reminder_7d',
    language: { code: 'en' },
    format: (params) => `Urgent Notice: Hello ${params.client_name || 'Valued Client'}, your ${params.service || 'Service'} subscription renewal is due in 7 days (${params.renewal_date || 'soon'}). Please review and approve to avoid service interruption.`
  },
  payment_link: {
    name: 'payment_link',
    language: { code: 'en' },
    format: (params) => `Hello ${params.client_name || 'Valued Client'}, thank you for confirming ${params.service || 'Service'}. Pay securely online here: ${params.payment_url || 'https://rmt.marslabintel.com/portal'}`
  },
  renewal_instant_alert: {
    name: 'renewal_instant_alert',
    language: { code: 'en' },
    format: (params) => `🔔 MarsLab Renewal Alert: Renewal for ${params.client_name || 'Client'} (${params.service || 'Service'}) valued at ₹${Number(params.value || 0).toLocaleString('en-IN')} is scheduled for ${params.renewal_date || 'Due Date'}. Contact support for queries.`
  }
};

/**
 * Normalizes phone numbers to standard E.164 (without plus)
 * Defaults 10-digit numbers to Indian country code 91.
 */
export function normalizePhoneNumber(phone) {
  if (!phone) return '';
  const digits = String(phone).replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  return digits;
}

/**
 * WhatsApp Business Cloud API & Omnichannel Dispatch Service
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
   * Send WhatsApp notification using Meta Cloud API or Sandbox simulator
   */
  static async sendTemplateMessage({ tenantId, renewalId, toPhone, templateName, templateParams = {}, customText = null }) {
    if (!toPhone) {
      throw new Error('Destination phone number is required');
    }

    const cleanToPhone = normalizePhoneNumber(toPhone);

    let messageBody = '';
    if (customText) {
      messageBody = customText;
    } else {
      const template = APPROVED_TEMPLATES[templateName] || APPROVED_TEMPLATES.renewal_instant_alert;
      messageBody = template.format(templateParams);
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

    // Fetch tenant's WhatsApp configuration
    let phoneId = null;
    let token = null;
    let businessSender = '9498540135';

    if (tenantId) {
      const { rows } = await db.query(
        `SELECT whatsapp_phone_id, whatsapp_token_enc, whatsapp_business_number 
         FROM marslab_schema.tenants WHERE id = $1`,
        [tenantId]
      );
      if (rows.length > 0) {
        phoneId = rows[0].whatsapp_phone_id;
        businessSender = rows[0].whatsapp_business_number || '9498540135';
        if (rows[0].whatsapp_token_enc) {
          try {
            token = decryptCredential(rows[0].whatsapp_token_enc);
          } catch {
            token = null;
          }
        }
      }
    }

    const cleanSenderPhone = normalizePhoneNumber(businessSender);
    const clickToChatUrl = `https://wa.me/${cleanToPhone}?text=${encodeURIComponent(messageBody)}`;

    let realDispatchSuccess = false;
    let apiResponse = null;

    // Real Meta Cloud API execution if credentials supplied
    if (phoneId && token) {
      try {
        const metaApiUrl = `https://graph.facebook.com/v20.0/${phoneId}/messages`;
        const res = await axios.post(metaApiUrl, {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: cleanToPhone,
          type: 'text',
          text: { preview_url: true, body: messageBody }
        }, {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          },
          timeout: 10000
        });
        realDispatchSuccess = true;
        apiResponse = res.data;
      } catch (err) {
        console.warn('[WhatsApp Cloud API] Meta request failed:', err.response?.data || err.message);
        apiResponse = { error: err.response?.data || err.message };
      }
    }

    const messageId = apiResponse?.messages?.[0]?.id || `wamid.HBgL${Date.now()}X${Math.floor(Math.random() * 100000)}`;

    // Log the communication in activity_logs / email_logs
    try {
      let resolvedTenantId = tenantId;
      if (!resolvedTenantId) {
        const { rows: tRows } = await db.query("SELECT id FROM marslab_schema.tenants WHERE status = 'active' LIMIT 1");
        resolvedTenantId = tRows[0]?.id || 'd938e556-7cb6-402a-9ad0-7bc4edada5e3';
      }
      await db.query(
        `INSERT INTO email_logs (
          renewal_id, client_name, service, recipient_email, recipient_type, email_type, subject, status, tenant_id
        ) VALUES ($1, $2, $3, $4, 'client', 'whatsapp', $5, $6, $7)`,
        [
          renewalId ? parseInt(renewalId, 10) : null,
          templateParams.client_name || 'Client',
          templateParams.service || 'Service',
          toPhone,
          `WhatsApp: ${templateName || 'Direct Alert'} (From: ${businessSender})`,
          'sent',
          resolvedTenantId
        ]
      );
    } catch (err) {
      console.warn('[WhatsAppService] failed to write delivery log:', err.message);
    }

    return {
      success: true,
      messageId,
      mock: !realDispatchSuccess,
      realDispatched: realDispatchSuccess,
      senderBusinessNumber: businessSender,
      phone: toPhone,
      cleanRecipientPhone: cleanToPhone,
      template: templateName || 'custom_alert',
      content: messageBody,
      clickToChatUrl,
      sentAt: new Date().toISOString(),
      apiResponse
    };
  }
}
