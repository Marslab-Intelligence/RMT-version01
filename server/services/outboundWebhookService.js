import crypto from 'crypto';
import db from '../db.js';
import { encryptCredential, decryptCredential } from '../utils/encryption.js';

export const SUPPORTED_WEBHOOK_EVENTS = [
  'renewal.created',
  'renewal.updated',
  'reminder.sent',
  'payment.received',
  'renewal.renewed'
];

/**
 * Generate HMAC-SHA256 signature for webhook payload
 * Header format: t=<timestamp>,v1=<hex_signature>
 */
export function signWebhookPayload(payloadString, secret, timestamp = Math.floor(Date.now() / 1000)) {
  const signedData = `${timestamp}.${payloadString}`;
  const signature = crypto.createHmac('sha256', secret).update(signedData).digest('hex');
  return {
    header: `t=${timestamp},v1=${signature}`,
    timestamp,
    signature
  };
}

/**
 * Verify webhook signature against payload
 */
export function verifyWebhookSignature(payloadString, header, secret, toleranceSeconds = 300) {
  if (!header || !secret) return false;
  const parts = header.split(',');
  let t = null;
  let v1 = null;
  for (const part of parts) {
    const [k, v] = part.split('=');
    if (k === 't') t = parseInt(v, 10);
    if (k === 'v1') v1 = v;
  }
  if (!t || !v1) return false;

  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - t) > toleranceSeconds) {
    return false; // Replay attack or stale timestamp
  }

  const expectedSig = crypto.createHmac('sha256', secret).update(`${t}.${payloadString}`).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(v1, 'hex'), Buffer.from(expectedSig, 'hex'));
}

/**
 * Outbound Webhook Service
 */
export class OutboundWebhookService {
  /**
   * Register a new webhook endpoint for a tenant
   */
  static async registerWebhook(tenantId, { url, secret, events }) {
    if (!url || !url.startsWith('http')) {
      throw new Error('Valid HTTP/HTTPS URL is required');
    }
    const filteredEvents = (events || []).filter(e => SUPPORTED_WEBHOOK_EVENTS.includes(e));
    if (filteredEvents.length === 0) {
      throw new Error(`At least one valid event must be selected. Supported: ${SUPPORTED_WEBHOOK_EVENTS.join(', ')}`);
    }

    const rawSecret = secret || crypto.randomBytes(24).toString('hex');
    const secretEnc = encryptCredential(rawSecret);

    const { rows } = await db.query(
      `INSERT INTO marslab_schema.tenant_outbound_webhooks (
        tenant_id, url, secret_enc, events, is_active
      ) VALUES ($1, $2, $3, $4, true)
      RETURNING id, tenant_id, url, events, is_active, created_at`,
      [tenantId, url, secretEnc, filteredEvents]
    );

    return {
      ...rows[0],
      secret: rawSecret // Return plaintext secret only on creation!
    };
  }

  /**
   * Dispatch an event to all subscribed webhooks for the tenant
   */
  static async dispatchEvent(tenantId, event, payload) {
    if (!tenantId || !event) return [];

    const { rows: webhooks } = await db.query(
      `SELECT id, url, secret_enc, events 
       FROM marslab_schema.tenant_outbound_webhooks 
       WHERE tenant_id = $1 AND is_active = true AND $2 = ANY(events)`,
      [tenantId, event]
    );

    const results = [];
    const payloadStr = JSON.stringify({
      id: crypto.randomUUID(),
      event,
      timestamp: new Date().toISOString(),
      tenant_id: tenantId,
      data: payload
    });

    for (const hook of webhooks) {
      let secret = 'default_secret';
      try {
        secret = decryptCredential(hook.secret_enc);
      } catch (err) {
        console.warn(`[Webhook] failed to decrypt secret for ${hook.id}:`, err.message);
      }

      const { header } = signWebhookPayload(payloadStr, secret);

      let success = false;
      let responseStatus = 0;
      let responseBody = '';

      try {
        // Attempt HTTP delivery if not test mock
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 4000);

        const res = await fetch(hook.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'RMT-Webhook-Delivery/1.0',
            'rmt-signature': header
          },
          body: payloadStr,
          signal: controller.signal
        });
        clearTimeout(timeout);

        responseStatus = res.status;
        responseBody = (await res.text()).substring(0, 1000);
        success = res.ok;
      } catch (reqErr) {
        responseStatus = 0;
        responseBody = reqErr.message || 'Request failed';
        success = false;
      }

      // Record delivery log
      const { rows: delivery } = await db.query(
        `INSERT INTO marslab_schema.outbound_webhook_deliveries (
          tenant_id, webhook_id, event, payload, response_status, response_body, success, attempts
        ) VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, 1)
        RETURNING id, success, response_status`,
        [tenantId, hook.id, event, payloadStr, responseStatus, responseBody, success]
      );

      results.push({
        webhookId: hook.id,
        url: hook.url,
        deliveryId: delivery[0]?.id,
        success,
        responseStatus
      });
    }

    return results;
  }
}
