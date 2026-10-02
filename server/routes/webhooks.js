import express from 'express';
import crypto from 'crypto';
import db from '../db.js';
import { sendCliqNotification } from '../services/cliqService.js';
import { broadcastEvent } from '../services/realtime.js';

const router = express.Router();

const WEBHOOK_SECRET = process.env.ZOHO_BOOKS_WEBHOOK_SECRET || '';
const ENCRYPTION_KEY = process.env.PAYMENT_ENCRYPTION_KEY || 'rmt_payment_secret_encryption_key_32chars_';

function decryptSecret(encryptedPayload) {
  if (!encryptedPayload || !encryptedPayload.includes(':')) return null;
  try {
    const [ivHex, tagHex, encrypted] = encryptedPayload.split(':');
    const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(ENCRYPTION_KEY.slice(0, 32)), Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    let decrypted = decipher.update(encrypted, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch (err) {
    return null;
  }
}

function isValidWebhookSecret(providedSecret, configuredSecret = WEBHOOK_SECRET) {
  if (!configuredSecret) return false;
  const expected = Buffer.from(configuredSecret);
  const provided = Buffer.from(String(providedSecret || ''));
  return expected.length === provided.length && crypto.timingSafeEqual(expected, provided);
}

/**
 * Zoho Books Inbound Webhook (Per-tenant or Global secret)
 */
router.post('/zoho-books', async (req, res) => {
  try {
    const tenantIdParam = req.query.tenantId || req.headers['x-tenant-id'] || 'marslab';

    // Check if tenant has a custom secret configured
    let secretToUse = WEBHOOK_SECRET;
    const { rows: configRows } = await db.query(
      `SELECT webhook_secret_enc FROM marslab_schema.tenant_payment_configs WHERE tenant_id = $1`,
      [tenantIdParam]
    );
    if (configRows.length > 0 && configRows[0].webhook_secret_enc) {
      const decrypted = decryptSecret(configRows[0].webhook_secret_enc);
      if (decrypted) secretToUse = decrypted;
    }

    if (!isValidWebhookSecret(req.headers['x-webhook-secret'], secretToUse)) {
      console.warn('[Zoho Webhook] Rejected request: missing or invalid X-Webhook-Secret header.');
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const { invoice } = req.body;
    if (!invoice) {
      return res.status(400).json({ error: 'Missing invoice payload' });
    }

    const { invoice_number, status, total, date, custom_fields } = invoice;

    const activeStatuses = ['sent', 'overdue', 'paid', 'partially_paid'];
    if (!status || !activeStatuses.includes(status.toLowerCase())) {
      return res.status(200).json({ message: `Ignored status change: status is "${status}"` });
    }

    const rmtIdField = custom_fields?.find(field => field.label === 'RMT ID');
    const rmtId = rmtIdField ? rmtIdField.value : null;

    if (!rmtId) {
      console.warn(`[Zoho Webhook] Received invoice ${invoice_number} but no RMT ID custom field found.`);
      return res.status(400).json({ error: 'RMT ID is required in custom fields for mapping.' });
    }

    const getRes = await db.query('SELECT * FROM renewals WHERE unique_id = $1', [rmtId]);
    if (getRes.rows.length === 0) {
      console.warn(`[Zoho Webhook] No matching RMT record found for RMT ID: ${rmtId}`);
      return res.status(404).json({ error: `RMT record ${rmtId} not found` });
    }

    const renewal = getRes.rows[0];

    let paymentState = 'unknown';
    const normalizedStatus = (status || '').toLowerCase();
    if (normalizedStatus === 'paid') paymentState = 'paid';
    else if (normalizedStatus === 'partially_paid') paymentState = 'partially_paid';
    else if (normalizedStatus === 'overdue') paymentState = 'overdue';
    else if (normalizedStatus === 'sent') paymentState = 'unpaid';

    const query = `
      UPDATE renewals 
      SET invoice_status = 'Sent',
          payment_state = $1,
          invoice_number = $2,
          invoice_value = $3,
          invoice_sent_date = $4,
          updated_at = CURRENT_TIMESTAMP
      WHERE unique_id = $5
      RETURNING *
    `;

    const { rows } = await db.query(query, [paymentState, invoice_number, parseFloat(total), date, rmtId]);
    const updated = rows[0];

    const previousData = JSON.stringify({
      invoice_status: renewal.invoice_status,
      invoice_number: renewal.invoice_number,
      invoice_value: renewal.invoice_value,
      invoice_sent_date: renewal.invoice_sent_date
    });

    const newData = JSON.stringify({
      invoice_status: updated.invoice_status,
      invoice_number: updated.invoice_number,
      invoice_value: updated.invoice_value,
      invoice_sent_date: updated.invoice_sent_date
    });

    await db.query(`
      INSERT INTO renewal_history (renewal_id, action, previous_data, new_data, performed_by)
      VALUES ($1, 'edited', $2, $3, NULL)
    `, [updated.id, previousData, newData]);

    const notificationMsg = `Invoice #${invoice_number} (₹${parseFloat(total).toLocaleString('en-IN')}) has been automatically synced from Zoho Books for client "${updated.client_name}" (${updated.service}).`;
    await db.query(`
      INSERT INTO notifications (role, title, message, type, link)
      VALUES ('admin', 'Invoice Synced via Zoho', $1, 'info', $2)
    `, [notificationMsg, `/renewals?search=${updated.unique_id}`]);

    const cliqMessage = `🧾 *Invoice Automatically Synced (Zoho)*\n*Client ID:* ${updated.unique_id}\n*Client:* ${updated.client_name}\n*Service:* ${updated.service}\n*Invoice #:* ${invoice_number}\n*Invoice Value:* ₹${parseFloat(total).toLocaleString('en-IN')}\n*Invoice Sent Date:* ${new Date(date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}`;
    await sendCliqNotification(cliqMessage, false);
    await sendCliqNotification(cliqMessage, true);

    broadcastEvent('renewals_updated', updated);
    return res.status(200).json({ message: 'Success', updated_record: updated });

  } catch (error) {
    console.error('[Zoho Webhook Error]:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * Tenant-Connected Razorpay Client Payment Webhook
 * POST /api/webhooks/razorpay/client-payments/:tenantId
 */
router.post('/razorpay/client-payments/:tenantId', async (req, res) => {
  try {
    const { tenantId } = req.params;
    const signature = req.headers['x-razorpay-signature'];

    const { rows: configRows } = await db.query(
      `SELECT webhook_secret_enc FROM marslab_schema.tenant_payment_configs WHERE tenant_id = $1`,
      [tenantId]
    );

    if (configRows.length > 0 && configRows[0].webhook_secret_enc && signature) {
      const webhookSecret = decryptSecret(configRows[0].webhook_secret_enc);
      if (webhookSecret) {
        const rawBody = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body);
        const expectedSig = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
        const sigBuf = Buffer.from(signature);
        const expBuf = Buffer.from(expectedSig);
        if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
          return res.status(400).json({ error: 'Invalid webhook signature.' });
        }
      }
    }

    const event = req.body;
    const paymentEntity = event?.payload?.payment?.entity || event?.payload?.payment_link?.entity;

    if (!paymentEntity) {
      return res.status(200).json({ received: true, ignored: 'No payment entity found' });
    }

    const notes = paymentEntity.notes || {};
    const renewalId = notes.renewal_id || notes.renewalId;
    const uniqueId = notes.unique_id || notes.uniqueId;

    let targetRenewal = null;
    if (renewalId) {
      const { rows } = await db.query(
        `SELECT * FROM marslab_schema.renewals WHERE id = $1 AND tenant_id = $2`,
        [parseInt(renewalId, 10), tenantId]
      );
      if (rows.length > 0) targetRenewal = rows[0];
    } else if (uniqueId) {
      const { rows } = await db.query(
        `SELECT * FROM marslab_schema.renewals WHERE unique_id = $1 AND tenant_id = $2`,
        [uniqueId, tenantId]
      );
      if (rows.length > 0) targetRenewal = rows[0];
    }

    if (!targetRenewal) {
      return res.status(200).json({ received: true, status: 'Renewal not found in notes' });
    }

    const paidAmount = Number(paymentEntity.amount || 0) / 100;
    const totalExpected = Number(targetRenewal.total_sales_cost || 0);

    const newPaymentState = (totalExpected > 0 && paidAmount < totalExpected) ? 'partially_paid' : 'paid';

    const { rows: updateRows } = await db.query(
      `UPDATE marslab_schema.renewals
       SET payment_state = $1,
           payment_amount = $2,
           payment_received_date = CURRENT_DATE,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $3 AND tenant_id = $4
       RETURNING *`,
      [newPaymentState, paidAmount, targetRenewal.id, tenantId]
    );

    const updated = updateRows[0];
    broadcastEvent('renewals_updated', updated);

    return res.json({ received: true, updatedRenewalId: updated.id, paymentState: newPaymentState });
  } catch (err) {
    console.error('Razorpay client payment webhook error:', err);
    return res.status(500).json({ error: 'Webhook processing failed' });
  }
});

/**
 * Generic Inbound Webhook (Tally, ERPs, Custom accounting systems)
 * POST /api/webhooks/generic-payments/:tenantId
 */
router.post('/generic-payments/:tenantId', async (req, res) => {
  try {
    const { tenantId } = req.params;
    const { unique_id, invoice_number, payment_state, amount, payment_date } = req.body;

    if (!unique_id) {
      return res.status(400).json({ error: 'unique_id is required' });
    }

    const validStates = ['paid', 'partially_paid', 'unpaid', 'overdue'];
    const resolvedState = validStates.includes(payment_state) ? payment_state : 'paid';

    const { rows } = await db.query(
      `UPDATE marslab_schema.renewals
       SET payment_state = $1,
           payment_amount = COALESCE($2, payment_amount),
           payment_received_date = COALESCE($3::date, CURRENT_DATE),
           invoice_number = COALESCE($4, invoice_number),
           updated_at = CURRENT_TIMESTAMP
       WHERE unique_id = $5 AND tenant_id = $6
       RETURNING *`,
      [resolvedState, amount ? parseFloat(amount) : null, payment_date || null, invoice_number || null, unique_id, tenantId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: `Renewal ${unique_id} not found for tenant` });
    }

    broadcastEvent('renewals_updated', rows[0]);
    return res.json({ success: true, updated: rows[0].unique_id, payment_state: resolvedState });
  } catch (err) {
    console.error('Generic payment webhook error:', err);
    return res.status(500).json({ error: 'Failed to process generic payment webhook' });
  }
});

export default router;
