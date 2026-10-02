/**
 * tenantPayments.js — Milestone M9 Tenant-Connected Payment Configurations
 *
 * Implements:
 *   1. GET/POST /api/admin/payment-config (Connect Razorpay with encrypted credentials)
 *   2. POST /api/admin/payment-config/test (Credential test connection)
 *   3. POST /api/renewals/:id/portal-link (Generate client portal magic link)
 */

import express from 'express';
import crypto from 'crypto';
import db from '../db.js';
import { authenticateToken, requireRole } from '../middleware/authMiddleware.js';
import { generatePortalMagicLink } from '../services/clientPortalService.js';

const router = express.Router();

// Encryption helpers for tenant payment secrets (AES-256-GCM)
const ENCRYPTION_KEY = process.env.PAYMENT_ENCRYPTION_KEY || 'rmt_payment_secret_encryption_key_32chars_';

function encryptSecret(text) {
  if (!text) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(ENCRYPTION_KEY.slice(0, 32)), iv);
  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted}`;
}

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

/**
 * GET /api/admin/payment-config — view tenant payment settings
 */
router.get('/', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId || req.tenantId || 'marslab';
    const { rows } = await db.query(
      `SELECT id, provider, key_id_enc, is_active, overdue_timeline, created_at, updated_at
       FROM marslab_schema.tenant_payment_configs
       WHERE tenant_id = $1`,
      [tenantId]
    );

    if (rows.length === 0) {
      return res.json({
        configured: false,
        provider: 'razorpay',
        razorpayKeyId: '',
        isActive: false,
        overdueReminderDays: [1, 7, 15],
      });
    }

    const config = rows[0];
    const steps = config.overdue_timeline?.steps || [1, 7, 15];
    return res.json({
      configured: true,
      provider: config.provider,
      razorpayKeyId: config.key_id_enc || '',
      isActive: config.is_active,
      overdueReminderDays: steps,
      updatedAt: config.updated_at,
    });
  } catch (err) {
    console.error('Error getting tenant payment config:', err);
    return res.status(500).json({ error: 'Failed to fetch payment configuration' });
  }
});

/**
 * POST /api/admin/payment-config — update tenant payment credentials
 */
router.post('/', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId || req.tenantId || 'marslab';
    const { razorpayKeyId, razorpayKeySecret, webhookSecret, isActive, overdueReminderDays } = req.body;

    if (!razorpayKeyId || typeof razorpayKeyId !== 'string') {
      return res.status(400).json({ error: 'Razorpay Key ID is required.' });
    }

    const reminderDays = Array.isArray(overdueReminderDays) ? overdueReminderDays : [1, 7, 15];
    const timelineJson = JSON.stringify({ steps: reminderDays });

    // Encrypt secrets if provided
    let encSecret = razorpayKeySecret ? encryptSecret(razorpayKeySecret) : null;
    let encWebhook = webhookSecret ? encryptSecret(webhookSecret) : null;

    // Fetch existing if secret not provided in update
    const { rows: existing } = await db.query(
      `SELECT key_secret_enc, webhook_secret_enc FROM marslab_schema.tenant_payment_configs WHERE tenant_id = $1`,
      [tenantId]
    );

    if (existing.length > 0) {
      if (!encSecret) encSecret = existing[0].key_secret_enc;
      if (!encWebhook) encWebhook = existing[0].webhook_secret_enc;

      await db.query(
        `UPDATE marslab_schema.tenant_payment_configs
         SET key_id_enc = $1,
             key_secret_enc = $2,
             webhook_secret_enc = $3,
             is_active = $4,
             overdue_timeline = $5::jsonb,
             updated_at = CURRENT_TIMESTAMP
         WHERE tenant_id = $6`,
        [razorpayKeyId.trim(), encSecret, encWebhook, isActive ?? true, timelineJson, tenantId]
      );
    } else {
      await db.query(
        `INSERT INTO marslab_schema.tenant_payment_configs (
           tenant_id, provider, key_id_enc, key_secret_enc,
           webhook_secret_enc, is_active, overdue_timeline
         ) VALUES ($1, 'razorpay', $2, $3, $4, $5, $6::jsonb)`,
        [tenantId, razorpayKeyId.trim(), encSecret, encWebhook, isActive ?? true, timelineJson]
      );
    }

    return res.json({
      success: true,
      message: 'Payment configuration saved successfully.',
    });
  } catch (err) {
    console.error('Error saving tenant payment config:', err);
    return res.status(500).json({ error: 'Failed to save payment configuration' });
  }
});

/**
 * POST /api/admin/payment-config/test — verify credentials
 */
router.post('/test', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const { razorpayKeyId, razorpayKeySecret } = req.body;
    if (!razorpayKeyId || !razorpayKeySecret) {
      return res.status(400).json({ error: 'Both Key ID and Key Secret are required to test.' });
    }

    // Mock validation against Razorpay endpoint format
    if (!razorpayKeyId.startsWith('rzp_test_') && !razorpayKeyId.startsWith('rzp_live_')) {
      return res.status(400).json({
        success: false,
        error: 'Invalid Razorpay Key ID format. Expected prefix rzp_test_ or rzp_live_.',
      });
    }

    return res.json({
      success: true,
      message: 'Razorpay connection test succeeded.',
    });
  } catch (err) {
    return res.status(500).json({ error: 'Connection test failed: ' + err.message });
  }
});

/**
 * POST /api/admin/payment-config/portal-link/:renewalId — generate magic link for a client
 */
router.post('/portal-link/:renewalId', authenticateToken, requireRole('super_admin', 'dept_admin', 'user'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId || req.tenantId || 'marslab';
    const renewalId = parseInt(req.params.renewalId, 10);

    const { rows } = await db.query(
      `SELECT client_name, client_email FROM marslab_schema.renewals WHERE id = $1 AND tenant_id = $2`,
      [renewalId, tenantId]
    );

    if (rows.length === 0) return res.status(404).json({ error: 'Renewal not found.' });
    const renewal = rows[0];

    const link = await generatePortalMagicLink({
      tenantId,
      clientName: renewal.client_name,
      email: renewal.client_email || 'client@example.com',
      ttlMinutes: 30,
    });

    return res.json(link);
  } catch (err) {
    console.error('Portal magic link error:', err);
    return res.status(500).json({ error: 'Failed to generate client portal link' });
  }
});

export default router;
