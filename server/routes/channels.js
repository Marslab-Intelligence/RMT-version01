import express from 'express';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import db from '../db.js';
import { encryptCredential, decryptCredential } from '../utils/encryption.js';
import { WhatsAppService, APPROVED_TEMPLATES } from '../services/whatsappService.js';
import { sendTeamsNotification } from '../services/teamsService.js';
import { sendCliqNotification } from '../services/cliqService.js';

const router = express.Router();

/**
 * GET /api/channels/config
 * Retrieves tenant's notification channels configuration
 */
router.get('/config', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId || req.tenant?.id;
    if (!tenantId) {
      return res.status(400).json({ error: 'Tenant context required' });
    }

    const { rows } = await db.query(
      `SELECT whatsapp_business_number, whatsapp_phone_id, whatsapp_waba_id,
              whatsapp_token_enc, whatsapp_enabled, team_channel_type,
              teams_webhook_url, teams_group_id, cliq_webhook_url, channel_status
       FROM marslab_schema.tenants WHERE id = $1`,
      [tenantId]
    );

    const cfg = rows[0] || {};

    return res.json({
      whatsapp: {
        businessNumber: cfg.whatsapp_business_number || '9498540135',
        phoneId: cfg.whatsapp_phone_id || '',
        wabaId: cfg.whatsapp_waba_id || '',
        hasToken: Boolean(cfg.whatsapp_token_enc),
        enabled: cfg.whatsapp_enabled !== false,
        defaultReceiver: '9003162394',
        templates: Object.keys(APPROVED_TEMPLATES)
      },
      teamChannel: {
        platform: cfg.team_channel_type || 'teams',
        teamsWebhookUrl: cfg.teams_webhook_url || '',
        teamsGroupId: cfg.teams_group_id || '',
        cliqWebhookUrl: cfg.cliq_webhook_url || '',
        status: cfg.channel_status || { whatsapp: 'active', team: 'connected' }
      }
    });
  } catch (err) {
    console.error('[channels/config GET]', err);
    return res.status(500).json({ error: 'Failed to fetch channel configuration' });
  }
});

/**
 * POST /api/channels/config
 * Saves tenant notification channel credentials and preferences
 */
router.post('/config', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId || req.tenant?.id;
    if (!tenantId) {
      return res.status(400).json({ error: 'Tenant context required' });
    }

    const {
      whatsappBusinessNumber,
      whatsappPhoneId,
      whatsappWabaId,
      whatsappToken,
      whatsappEnabled,
      teamChannelType,
      teamsWebhookUrl,
      teamsGroupId,
      cliqWebhookUrl
    } = req.body;

    const queryParams = [
      whatsappBusinessNumber || '9498540135',
      whatsappPhoneId || null,
      whatsappWabaId || null,
      whatsappEnabled !== false,
      teamChannelType === 'cliq' ? 'cliq' : 'teams',
      teamsWebhookUrl || null,
      teamsGroupId || null,
      cliqWebhookUrl || null,
      tenantId
    ];

    let updateSql = `
      UPDATE marslab_schema.tenants
      SET whatsapp_business_number = $1,
          whatsapp_phone_id = $2,
          whatsapp_waba_id = $3,
          whatsapp_enabled = $4,
          team_channel_type = $5,
          teams_webhook_url = $6,
          teams_group_id = $7,
          cliq_webhook_url = $8,
          updated_at = CURRENT_TIMESTAMP
    `;

    if (whatsappToken && whatsappToken.trim().length > 0) {
      const encrypted = encryptCredential(whatsappToken.trim());
      updateSql += `, whatsapp_token_enc = '${encrypted}'`;
    }

    updateSql += ` WHERE id = $9 RETURNING *`;

    const { rows } = await db.query(updateSql, queryParams);
    const updated = rows[0];

    return res.json({
      success: true,
      message: 'Channel settings saved successfully',
      whatsapp: {
        businessNumber: updated.whatsapp_business_number,
        phoneId: updated.whatsapp_phone_id,
        wabaId: updated.whatsapp_waba_id,
        hasToken: Boolean(updated.whatsapp_token_enc),
        enabled: updated.whatsapp_enabled
      },
      teamChannel: {
        platform: updated.team_channel_type,
        teamsWebhookUrl: updated.teams_webhook_url,
        teamsGroupId: updated.teams_group_id,
        cliqWebhookUrl: updated.cliq_webhook_url
      }
    });
  } catch (err) {
    console.error('[channels/config POST]', err);
    return res.status(500).json({ error: err.message || 'Failed to save channel configuration' });
  }
});

/**
 * POST /api/channels/test-whatsapp
 * Dispatches a test WhatsApp message to specified number (default 9003162394)
 */
router.post('/test-whatsapp', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId || req.tenant?.id;
    const { toPhone, templateName, customText } = req.body;

    const targetPhone = toPhone || '9003162394';

    const result = await WhatsAppService.sendTemplateMessage({
      tenantId,
      toPhone: targetPhone,
      templateName: templateName || 'renewal_reminder_30d',
      templateParams: {
        client_name: 'Demo Client (Sandbox Test)',
        service: 'Microsoft 365 Enterprise',
        renewal_date: new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
        value: '45000',
        payment_url: 'https://rmt.marslabintel.com/portal'
      },
      customText: customText || null
    });

    return res.json(result);
  } catch (err) {
    console.error('[channels/test-whatsapp]', err);
    return res.status(400).json({ error: err.message || 'Failed to dispatch test WhatsApp' });
  }
});

/**
 * POST /api/channels/test-team
 * Automatically tests connection to Microsoft Teams or Zoho Cliq
 */
router.post('/test-team', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const { platform, webhookUrl, groupId } = req.body;

    if (platform === 'teams') {
      const targetUrl = webhookUrl;
      const testMsg = `🔔 **MarsLab RMT — Microsoft Teams Channel Connected!**\nYour team channel has been successfully verified. Renewal dispatches and critical alerts will be broadcasted to this team group (${groupId || 'Primary Workspace'}).`;

      const result = await sendTeamsNotification(targetUrl, testMsg, {
        title: 'MarsLab RMT — Team Channel Connected',
        link: 'http://localhost:3001/renewals',
        linkTitle: 'Open Renewal Console',
        facts: [
          { title: 'Status', value: 'Connected & Active' },
          { title: 'Environment', value: 'Enterprise Sandbox' },
          { title: 'Teams Group ID', value: groupId || 'Primary Webhook' }
        ]
      });

      return res.json({
        success: result.success,
        platform: 'teams',
        simulated: result.simulated || false,
        message: result.simulated
          ? 'Microsoft Teams simulation active (provide an incoming webhook URL to test live post)'
          : 'Notification dispatched to Microsoft Teams successfully!',
        details: result
      });
    }

    if (platform === 'cliq') {
      const testMsg = `🚀 *MarsLab RMT — Zoho Cliq Channel Connected!*\nRenewal alerts and instant notifications are now connected to Zoho Cliq.`;
      const result = await sendCliqNotification(testMsg, false);
      return res.json({
        success: result.success,
        platform: 'cliq',
        simulated: result.simulated || false,
        message: result.simulated
          ? 'Zoho Cliq simulation active (provide ZOHO_CLIQ_WEBHOOK_URL for live send)'
          : 'Notification dispatched to Zoho Cliq successfully!',
        details: result
      });
    }

    return res.status(400).json({ error: 'Invalid platform: specify "teams" or "cliq"' });
  } catch (err) {
    console.error('[channels/test-team]', err);
    return res.status(500).json({ error: err.message || 'Failed to test team channel' });
  }
});

/**
 * GET /api/channels/demo-renewals
 * Returns list of renewals associated with receiver 9003162394 for testing in sandbox
 */
router.get('/demo-renewals', authenticateToken, async (req, res) => {
  try {
    const tenantId = req.user.tenantId || req.tenant?.id;
    const { rows } = await db.query(
      `SELECT id, unique_id, client_name, service, contact_number, client_email,
              renewal_date, value, status, whatsapp_opt_out
       FROM marslab_schema.renewals
       WHERE tenant_id = $1 AND (contact_number = '9003162394' OR contact_number LIKE '%9003162394%')
       ORDER BY id DESC
       LIMIT 10`,
      [tenantId]
    );

    // If none found for this tenant, fallback to any demo renewal with that number
    if (rows.length === 0) {
      const fallback = await db.query(
        `SELECT id, unique_id, client_name, service, contact_number, client_email,
                renewal_date, value, status, whatsapp_opt_out
         FROM marslab_schema.renewals
         WHERE contact_number = '9003162394'
         LIMIT 10`
      );
      return res.json(fallback.rows);
    }

    return res.json(rows);
  } catch (err) {
    console.error('[channels/demo-renewals]', err);
    return res.status(500).json({ error: 'Failed to fetch demo renewals' });
  }
});

/**
 * POST /api/channels/dispatch-renewal/:renewalId
 * Dispatches a live reminder for a specific renewal to WhatsApp and Team Channel
 */
router.post('/dispatch-renewal/:renewalId', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId || req.tenant?.id;
    const renewalId = req.params.renewalId;

    const { rows } = await db.query(
      `SELECT * FROM marslab_schema.renewals WHERE id = $1`,
      [renewalId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Renewal record not found' });
    }

    const renewal = rows[0];
    const clientPhone = renewal.contact_number || '9003162394';

    // 1. WhatsApp Dispatch
    const waResult = await WhatsAppService.sendTemplateMessage({
      tenantId,
      renewalId: renewal.id,
      toPhone: clientPhone,
      templateName: 'renewal_reminder_30d',
      templateParams: {
        client_name: renewal.client_name,
        service: renewal.service,
        renewal_date: renewal.renewal_date,
        value: renewal.value,
        payment_url: `https://rmt.marslabintel.com/portal?ref=${renewal.unique_id}`
      }
    });

    // 2. Team notification dispatch (Teams or Cliq)
    const { rows: tRows } = await db.query(
      `SELECT team_channel_type, teams_webhook_url, teams_group_id, cliq_webhook_url 
       FROM marslab_schema.tenants WHERE id = $1`,
      [tenantId]
    );
    const tenantConfig = tRows[0] || {};
    let teamResult = null;

    const alertText = `📢 **Upcoming Renewal Reminder Dispatched**\nClient: **${renewal.client_name}**\nService: ${renewal.service}\nValue: ₹${Number(renewal.value || 0).toLocaleString('en-IN')}\nDue Date: ${renewal.renewal_date}\nDispatched to WhatsApp: ${clientPhone}`;

    if (tenantConfig.team_channel_type === 'cliq') {
      teamResult = await sendCliqNotification(alertText, true);
    } else {
      teamResult = await sendTeamsNotification(tenantConfig.teams_webhook_url, alertText, {
        title: `Renewal Alert: ${renewal.client_name}`,
        link: `http://localhost:3001/renewals?search=${encodeURIComponent(renewal.unique_id)}`,
        linkTitle: `View ${renewal.unique_id}`,
        facts: [
          { title: 'Client', value: renewal.client_name },
          { title: 'Service', value: renewal.service },
          { title: 'Amount', value: `₹${Number(renewal.value || 0).toLocaleString('en-IN')}` },
          { title: 'Due Date', value: renewal.renewal_date },
          { title: 'WhatsApp Sent To', value: clientPhone }
        ]
      });
    }

    return res.json({
      success: true,
      message: `Renewal reminder dispatched to client WhatsApp (${clientPhone}) and team channel`,
      whatsapp: waResult,
      team: teamResult,
      renewal: {
        id: renewal.id,
        unique_id: renewal.unique_id,
        client_name: renewal.client_name,
        service: renewal.service,
        contact_number: clientPhone
      }
    });
  } catch (err) {
    console.error('[channels/dispatch-renewal]', err);
    return res.status(500).json({ error: err.message || 'Failed to dispatch renewal notification' });
  }
});

export default router;
