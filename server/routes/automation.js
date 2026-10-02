import express from 'express';
import db from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { processRenewals, generateDryRunPreview, sendDailyDigest } from '../services/scheduler.js';
import { sendEmail, getTenantSenderConfig } from '../services/emailService.js';
import { automationToggleEmail } from '../templates/emailTemplates.js';
import { getTimelines, saveTimeline, deleteTimeline, DEFAULT_TIMELINE_STEPS } from '../services/timelineService.js';
import { encryptSecret } from '../utils/crypto.js';

const router = express.Router();

// Get automation status and log history
router.get('/status', authenticateToken, async (req, res) => {
  try {
    const { rows: settings } = await db.query(`SELECT key, value FROM automation_settings`);
    const statusRow = settings.find(s => s.key === 'email_automation');
    const status = statusRow ? statusRow.value : 'stop'; // Section 6.3b: starts with 'stop' (OFF)

    const testSendRow = settings.find(s => s.key === 'test_send_completed_at');
    const dryRunRow = settings.find(s => s.key === 'dry_run_completed_at');

    const { rows: [tenant] } = await db.query(
      `SELECT test_send_completed_at, dry_run_completed_at FROM tenants WHERE id = $1`,
      [req.user.tenantId]
    );

    const firstDaySafety = {
      test_send_completed: Boolean(testSendRow?.value || tenant?.test_send_completed_at),
      dry_run_completed: Boolean(dryRunRow?.value || tenant?.dry_run_completed_at),
      can_enable: Boolean((testSendRow?.value || tenant?.test_send_completed_at) && (dryRunRow?.value || tenant?.dry_run_completed_at)),
    };

    const { rows: logs } = await db.query(`
      SELECT al.*, u.full_name as performed_by_name 
      FROM automation_logs al 
      LEFT JOIN users u ON al.performed_by = u.id 
      ORDER BY al.performed_at DESC
    `);

    res.json({ status, firstDaySafety, logs });
  } catch (err) {
    console.error('Error fetching automation status:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Update automation status (Admin only) with First-Day Safety enforcement (Section 6.3b)
router.post('/toggle', authenticateToken, requireRole('super_admin'), async (req, res) => {
  const { action, note } = req.body;

  if (!action || !['start', 'stop'].includes(action)) {
    return res.status(400).json({ error: 'Invalid action. Must be start or stop.' });
  }

  if (!note || note.trim() === '') {
    return res.status(400).json({ error: 'A note explaining the reason is required.' });
  }

  try {
    if (action === 'start') {
      // First-Day Safety Gate (Section 6.3b)
      const { rows: settings } = await db.query(
        `SELECT key, value FROM automation_settings WHERE key IN ('test_send_completed_at', 'dry_run_completed_at')`
      );
      const { rows: [tenant] } = await db.query(
        `SELECT test_send_completed_at, dry_run_completed_at FROM tenants WHERE id = $1`,
        [req.user.tenantId]
      );

      const hasTestSend = Boolean(settings.find(s => s.key === 'test_send_completed_at')?.value || tenant?.test_send_completed_at);
      const hasDryRun = Boolean(settings.find(s => s.key === 'dry_run_completed_at')?.value || tenant?.dry_run_completed_at);

      if (!hasTestSend || !hasDryRun) {
        return res.status(400).json({
          error: 'First-day safety: A test send to your email and a dry-run preview are required before turning automation on.',
          details: {
            test_send_completed: hasTestSend,
            dry_run_completed: hasDryRun,
          }
        });
      }
    }

    // Update setting in db
    await db.query(`
      INSERT INTO automation_settings (key, value, updated_by, updated_at)
      VALUES ('email_automation', $1, $2, CURRENT_TIMESTAMP)
      ON CONFLICT (tenant_id, key) DO UPDATE 
      SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at
    `, [action, req.user.id]);

    if (action === 'start') {
      setTimeout(() => {
        processRenewals(req.user.tenantId).catch(err => console.error('Error in triggered processRenewals:', err));
      }, 500);
    }

    // Insert log
    await db.query(`
      INSERT INTO automation_logs (action, note, performed_by)
      VALUES ($1, $2, $3)
    `, [action, note, req.user.id]);

    // Send email notifications to finances and sales teams
    try {
      const { rows: recipients } = await db.query(`
        SELECT email FROM users 
        WHERE role = 'user'
          AND email IS NOT NULL
          AND email != ''
      `);
      
      const toEmails = recipients.map(r => r.email).filter(Boolean);
      if (toEmails.length > 0) {
        const adminName = req.user.fullName || 'Admin';
        const { subject, html } = automationToggleEmail({ action, note, adminName });
        
        const emailResult = await sendEmail({
          to: toEmails.join(','),
          subject,
          html,
          tenantId: req.user.tenantId,
        });
        await db.query(`
          INSERT INTO email_logs (renewal_id, client_name, service, recipient_email, recipient_type, email_type, subject, status, error_message)
          VALUES (NULL, 'System / Automation', 'Email Automation Toggle', $1, 'user', 'automation_toggle', $2, $3, $4)
        `, [toEmails.join(','), subject, emailResult.success ? 'sent' : 'failed', emailResult.error || null]);
      }
    } catch (emailErr) {
      console.error('Failed to send automation toggle email:', emailErr);
    }

    // Create system notification for all users
    await db.query(`
      INSERT INTO notifications (title, message, type)
      VALUES ($1, $2, 'info')
    `, [
      `Email Automation ${action === 'start' ? 'Resumed' : 'Paused'}`,
      `Email automation has been ${action === 'start' ? 'started' : 'stopped'} by admin ${req.user.fullName}. Reason: ${note}`
    ]);

    const { rows: updatedSettings } = await db.query(`SELECT value FROM automation_settings WHERE key = 'email_automation'`);
    const status = updatedSettings.length > 0 ? updatedSettings[0].value : 'stop';

    const { rows: logs } = await db.query(`
      SELECT al.*, u.full_name as performed_by_name 
      FROM automation_logs al 
      LEFT JOIN users u ON al.performed_by = u.id 
      ORDER BY al.performed_at DESC
    `);

    res.json({ status, logs });
  } catch (err) {
    console.error('Error toggling automation:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Dry-Run Preview Endpoint (Section 6.3b)
router.get('/dry-run', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  try {
    const preview = await generateDryRunPreview(req.user.tenantId);
    res.json(preview);
  } catch (err) {
    console.error('Dry run error:', err);
    res.status(500).json({ error: 'Failed to generate dry-run preview' });
  }
});

// Test Send Endpoint to Super Admin's Email (Section 6.3b, 8.11)
router.post('/test-send', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const targetEmail = req.body?.to || req.user.email;
    if (!targetEmail) {
      return res.status(400).json({ error: 'Target email is required.' });
    }

    const tenantSender = await getTenantSenderConfig(req.user.tenantId);
    const subject = `[Test Send] Renewal Reminder Verification – ${tenantSender.senderName}`;
    const html = `
      <div style="font-family:sans-serif;padding:24px;max-width:600px;margin:0 auto;border:1px solid #e2e8f0;border-radius:12px;">
        <h2 style="color:#0284c7;margin-top:0;">✅ RMT Email Verification Test</h2>
        <p>Hello <strong>${req.user.fullName}</strong>,</p>
        <p>This is a verification test email confirming your tenant email sender and branding configuration.</p>
        <div style="background:#f8fafc;border-left:4px solid #0284c7;padding:12px 16px;margin:16px 0;">
          <p style="margin:4px 0;"><strong>Sender Name:</strong> ${tenantSender.senderName}</p>
          <p style="margin:4px 0;"><strong>Sender Address:</strong> ${tenantSender.senderString}</p>
          <p style="margin:4px 0;"><strong>Delivered To:</strong> ${targetEmail}</p>
          <p style="margin:4px 0;"><strong>Tenant ID:</strong> ${req.user.tenantId}</p>
        </div>
        <p style="color:#64748b;font-size:12px;margin-bottom:0;">This completes step (a) of First-Day Safety verification.</p>
      </div>
    `;

    const result = await sendEmail({
      to: targetEmail,
      subject,
      html,
      from: tenantSender.senderString,
      tenantId: req.user.tenantId,
    });

    if (!result.success) {
      return res.status(500).json({ error: 'Failed to dispatch test email', details: result.error });
    }

    await db.query(`
      UPDATE tenants SET test_send_completed_at = CURRENT_TIMESTAMP WHERE id = $1
    `, [req.user.tenantId]);

    await db.query(`
      INSERT INTO automation_settings (key, value, updated_at)
      VALUES ('test_send_completed_at', CURRENT_TIMESTAMP::text, CURRENT_TIMESTAMP)
      ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP
    `);

    res.json({
      success: true,
      message: `Test email successfully sent to ${targetEmail}.`,
      simulated: Boolean(result.simulated),
      sender: tenantSender.senderString,
    });
  } catch (err) {
    console.error('Test send error:', err);
    res.status(500).json({ error: 'Failed to send test email' });
  }
});

// Reminder Timelines API (Section 8.1)
router.get('/timelines', authenticateToken, async (req, res) => {
  try {
    const timelines = await getTimelines();
    res.json({
      timelines,
      default_steps: DEFAULT_TIMELINE_STEPS,
    });
  } catch (err) {
    console.error('Error fetching timelines:', err);
    res.status(500).json({ error: 'Failed to fetch reminder timelines' });
  }
});

router.post('/timelines', authenticateToken, requireRole('super_admin'), async (req, res) => {
  const { id, scope_type, scope_id, steps, is_active } = req.body;
  if (!scope_type || !['tenant', 'department', 'category'].includes(scope_type)) {
    return res.status(400).json({ error: 'scope_type must be tenant, department, or category.' });
  }
  if (!Array.isArray(steps) || steps.length === 0) {
    return res.status(400).json({ error: 'steps must be a non-empty array.' });
  }

  try {
    const saved = await saveTimeline({ id, scope_type, scope_id, steps, is_active });
    res.json({ success: true, timeline: saved });
  } catch (err) {
    console.error('Error saving timeline:', err);
    res.status(500).json({ error: 'Failed to save reminder timeline' });
  }
});

router.delete('/timelines/:id', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const deleted = await deleteTimeline(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Timeline not found.' });
    res.json({ success: true, message: 'Timeline deleted successfully.' });
  } catch (err) {
    console.error('Error deleting timeline:', err);
    res.status(500).json({ error: 'Failed to delete timeline' });
  }
});

// Tenant Custom Email Config API (Section 8.11, D-14)
router.get('/email-config', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const { rows: configs } = await db.query(
      `SELECT id, sender_name, sender_email, reply_to_mode, smtp_host, smtp_port, smtp_user, smtp_secure, is_verified,
              (smtp_pass_encrypted IS NOT NULL AND smtp_pass_encrypted != '') as has_password, updated_at
       FROM tenant_email_configs WHERE tenant_id = $1`,
      [req.user.tenantId]
    );

    const { rows: [tenant] } = await db.query(
      `SELECT company_name FROM tenants WHERE id = $1`,
      [req.user.tenantId]
    );

    res.json({
      config: configs[0] || null,
      defaultSenderName: `${tenant?.company_name || 'Renewal Management'} Renewals`,
      defaultSenderEmail: process.env.SMTP_FROM_EMAIL || 'renewals@marslab.in',
    });
  } catch (err) {
    console.error('Error fetching email config:', err);
    res.status(500).json({ error: 'Failed to fetch email config' });
  }
});

router.post('/email-config', authenticateToken, requireRole('super_admin'), async (req, res) => {
  const { sender_name, sender_email, reply_to_mode, smtp_host, smtp_port, smtp_user, smtp_password, smtp_secure, is_verified } = req.body;

  try {
    const encryptedPass = smtp_password ? encryptSecret(smtp_password) : null;

    let query = `
      INSERT INTO tenant_email_configs (
        tenant_id, sender_name, sender_email, reply_to_mode,
        smtp_host, smtp_port, smtp_user, smtp_secure, is_verified,
        smtp_pass_encrypted, updated_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, CURRENT_TIMESTAMP)
      ON CONFLICT (tenant_id) DO UPDATE SET
        sender_name = EXCLUDED.sender_name,
        sender_email = EXCLUDED.sender_email,
        reply_to_mode = EXCLUDED.reply_to_mode,
        smtp_host = EXCLUDED.smtp_host,
        smtp_port = EXCLUDED.smtp_port,
        smtp_user = EXCLUDED.smtp_user,
        smtp_secure = EXCLUDED.smtp_secure,
        is_verified = EXCLUDED.is_verified,
        updated_at = CURRENT_TIMESTAMP
    `;
    const params = [
      req.user.tenantId, sender_name || null, sender_email || null, reply_to_mode || 'owner',
      smtp_host || null, parseInt(smtp_port, 10) || 587, smtp_user || null, Boolean(smtp_secure),
      Boolean(is_verified), encryptedPass
    ];

    if (encryptedPass) {
      query += `, smtp_pass_encrypted = EXCLUDED.smtp_pass_encrypted`;
    }

    query += ` RETURNING id, sender_name, sender_email, is_verified`;

    const { rows } = await db.query(query, params);
    res.json({ success: true, config: rows[0] });
  } catch (err) {
    console.error('Error saving email config:', err);
    res.status(500).json({ error: 'Failed to save email config' });
  }
});

// Daily Digest manual trigger endpoint (Section 8.1)
router.post('/send-digest', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    await sendDailyDigest(req.user.tenantId);
    res.json({ success: true, message: 'Daily digest sent successfully.' });
  } catch (err) {
    console.error('Error sending daily digest:', err);
    res.status(500).json({ error: 'Failed to send daily digest' });
  }
});

export default router;
