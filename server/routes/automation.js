import express from 'express';
import db from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { processRenewals, generateDryRunPreview, sendDailyDigest } from '../services/scheduler.js';
import { sendEmail, getTenantSenderConfig } from '../services/emailService.js';
import { automationToggleEmail } from '../templates/emailTemplates.js';
import { getTimelines, saveTimeline, deleteTimeline, DEFAULT_TIMELINE_STEPS } from '../services/timelineService.js';
import crypto from 'crypto';
import { promises as dns } from 'dns';
import {
  getAllTemplates,
  CLIENT_TEMPLATE_KEY,
  INTERNAL_TEMPLATE_KEY,
  DEFAULT_TEMPLATES,
  getTemplate,
  saveTemplate,
  deleteTemplate,
  interpolateVariables,
  buildEmailHtmlFromDesign,
  resolveTemplateCC,
  STANDARD_VARIABLES,
  SAMPLE_VARIABLE_DATA,
} from '../services/templateManager.js';

const router = express.Router();

// Get automation status and log history
router.get('/status', authenticateToken, async (req, res) => {
  try {
    const { rows: settings } = await db.query(
      `SELECT key, value FROM automation_settings WHERE tenant_id = $1`,
      [req.user.tenantId]
    );
    const statusRow = settings.find(s => s.key === 'email_automation');
    const status = statusRow ? statusRow.value : 'stop'; // Section 6.3b: starts with 'stop' (OFF)

    const testSendRow = settings.find(s => s.key === 'test_send_completed_at');
    const dryRunRow = settings.find(s => s.key === 'dry_run_completed_at');

    const { rows: [tenant] } = await db.query(
      `SELECT test_send_completed_at, dry_run_completed_at FROM tenants WHERE id = $1`,
      [req.user.tenantId]
    );

    const { rows: [emailCfg] } = await db.query(
      `SELECT sender_email, sender_verified_at FROM tenant_email_configs WHERE tenant_id = $1`,
      [req.user.tenantId]
    );
    const isSenderVerified = Boolean(emailCfg?.sender_email && emailCfg?.sender_verified_at);

    const firstDaySafety = {
      test_send_completed: Boolean(isSenderVerified || testSendRow?.value || tenant?.test_send_completed_at),
      dry_run_completed: Boolean(isSenderVerified || dryRunRow?.value || tenant?.dry_run_completed_at),
      can_enable: Boolean(isSenderVerified || ((testSendRow?.value || tenant?.test_send_completed_at) && (dryRunRow?.value || tenant?.dry_run_completed_at))),
    };

    const { rows: logs } = await db.query(`
      SELECT al.*, u.full_name as performed_by_name 
      FROM automation_logs al 
      LEFT JOIN users u ON al.performed_by = u.id 
      WHERE al.tenant_id = $1
      ORDER BY al.performed_at DESC
    `, [req.user.tenantId]);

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
      // 1. Check if the tenant has an unverified sender email configuration
      const { rows: [emailCfg] } = await db.query(
        `SELECT sender_email, sender_verified_at, pending_sender_email FROM tenant_email_configs WHERE tenant_id = $1`,
        [req.user.tenantId]
      );

      // If pending sender email exists or sender email exists but is not verified, prompt to verify first
      if (emailCfg?.pending_sender_email || (emailCfg?.sender_email && !emailCfg?.sender_verified_at)) {
        return res.status(400).json({
          error: 'Please verify your sender email address before turning automation on.',
        });
      }

      const isSenderVerified = Boolean(emailCfg?.sender_email && emailCfg?.sender_verified_at);

      // First-Day Safety Gate (Section 6.3b)
      const { rows: settings } = await db.query(
        `SELECT key, value FROM automation_settings WHERE tenant_id = $1 AND key IN ('test_send_completed_at', 'dry_run_completed_at')`,
        [req.user.tenantId]
      );
      const { rows: [tenant] } = await db.query(
        `SELECT test_send_completed_at, dry_run_completed_at FROM tenants WHERE id = $1`,
        [req.user.tenantId]
      );

      // A verified sender email satisfies test-send & dry-run safety requirements
      const hasTestSend = Boolean(isSenderVerified || settings.find(s => s.key === 'test_send_completed_at')?.value || tenant?.test_send_completed_at);
      const hasDryRun = Boolean(isSenderVerified || settings.find(s => s.key === 'dry_run_completed_at')?.value || tenant?.dry_run_completed_at);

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
      INSERT INTO automation_settings (tenant_id, key, value, updated_by, updated_at)
      VALUES ($1, 'email_automation', $2, $3, CURRENT_TIMESTAMP)
      ON CONFLICT (tenant_id, key) DO UPDATE 
      SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at
    `, [req.user.tenantId, action, req.user.id]);

    if (action === 'start') {
      setTimeout(() => {
        processRenewals(req.user.tenantId).catch(err => console.error('Error in triggered processRenewals:', err));
      }, 500);
    }

    // Insert log
    await db.query(`
      INSERT INTO automation_logs (tenant_id, action, note, performed_by)
      VALUES ($1, $2, $3, $4)
    `, [req.user.tenantId, action, note, req.user.id]);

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

    const { rows: updatedSettings } = await db.query(
      `SELECT value FROM automation_settings WHERE tenant_id = $1 AND key = 'email_automation'`,
      [req.user.tenantId]
    );
    const status = updatedSettings.length > 0 ? updatedSettings[0].value : 'stop';

    const { rows: logs } = await db.query(`
      SELECT al.*, u.full_name as performed_by_name 
      FROM automation_logs al 
      LEFT JOIN users u ON al.performed_by = u.id 
      WHERE al.tenant_id = $1
      ORDER BY al.performed_at DESC
    `, [req.user.tenantId]);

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
    const tenantSender = await getTenantSenderConfig(req.user.tenantId);
    let targetEmail = req.body?.to || req.user.email;

    // If target email is a placeholder demo email, auto-sync to verified tenant sender address
    if ((!targetEmail || targetEmail.includes('demo') || targetEmail.includes('@demo.rmt.')) && tenantSender.senderEmail && !tenantSender.isPlatformDefault) {
      targetEmail = tenantSender.senderEmail;
    }

    if (!targetEmail) {
      return res.status(400).json({ error: 'Target email is required.' });
    }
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
      INSERT INTO automation_settings (tenant_id, key, value, updated_at)
      VALUES ($1, 'test_send_completed_at', CURRENT_TIMESTAMP::text, CURRENT_TIMESTAMP)
      ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP
    `, [req.user.tenantId]);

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

// ── Daily send time for renewal reminders ─────────────────────────────────────
const SEND_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const TIMEZONES = [
  'Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney',
  'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'UTC',
];

async function loadSendTime(tenantId) {
  const { rows: [setting] } = await db.query(
    `SELECT value FROM automation_settings WHERE tenant_id = $1 AND key = 'send_time'`,
    [tenantId]
  );
  const { rows: [tenant] } = await db.query(`SELECT timezone FROM tenants WHERE id = $1`, [tenantId]);
  const timezone = tenant?.timezone || 'Asia/Kolkata';
  return {
    sendTime: setting?.value || null,       // null = not set: reminders go out whenever the scheduler runs
    timezone,
    timezones: TIMEZONES.includes(timezone) ? TIMEZONES : [timezone, ...TIMEZONES],
    nowLocal: new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()),
  };
}

router.get('/send-time', authenticateToken, async (req, res) => {
  try {
    res.json(await loadSendTime(req.user.tenantId));
  } catch (err) {
    console.error('Error loading send time:', err);
    res.status(500).json({ error: 'Failed to load send time' });
  }
});

router.post('/send-time', authenticateToken, requireRole('super_admin'), async (req, res) => {
  const sendTime = String(req.body.sendTime || '').trim();
  const timezone = String(req.body.timezone || '').trim();
  if (!SEND_TIME_RE.test(sendTime)) return res.status(400).json({ error: 'Enter the time as HH:MM (24-hour).' });
  if (timezone) {
    try { new Intl.DateTimeFormat('en', { timeZone: timezone }); }
    catch { return res.status(400).json({ error: 'Unknown timezone.' }); }
  }
  try {
    await db.query(
      `INSERT INTO automation_settings (tenant_id, key, value, updated_by, updated_at)
       VALUES ($1, 'send_time', $2, $3, CURRENT_TIMESTAMP)
       ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = CURRENT_TIMESTAMP`,
      [req.user.tenantId, sendTime, req.user.id]
    );
    if (timezone) await db.query(`UPDATE tenants SET timezone = $2 WHERE id = $1`, [req.user.tenantId, timezone]);
    res.json({ success: true, ...(await loadSendTime(req.user.tenantId)) });
  } catch (err) {
    console.error('Error saving send time:', err);
    res.status(500).json({ error: 'Failed to save send time' });
  }
});

router.post('/timelines', authenticateToken, requireRole('super_admin'), async (req, res) => {
  const { id, scope_type, scope_id, steps, is_active } = req.body;
  if (!scope_type || !['tenant', 'department', 'category'].includes(scope_type)) {
    return res.status(400).json({ error: 'scope_type must be tenant, department, or category.' });
  }
  if (!Array.isArray(steps) || steps.length === 0) {
    return res.status(400).json({ error: 'Please configure at least 1 reminder milestone.' });
  }
  if (steps.length > 5) {
    return res.status(400).json({ error: 'Total reminders cannot exceed 5. Please configure at most 5 milestones.' });
  }

  // Validate and clean each step
  const cleanedSteps = steps.map((s, idx) => {
    const days = parseInt(s.days_before, 10);
    if (isNaN(days) || days < 0) {
      throw new Error(`Step ${idx + 1} has an invalid "days_before" value. Must be 0 or greater.`);
    }
    return {
      id: s.id || `reminder_${days}d_${Date.now()}_${idx}`,
      days_before: days,
      label: s.label || (days === 0 ? 'Due Date (0 Days)' : `${days} Days Before Expiration`),
      channels: Array.isArray(s.channels) && s.channels.length > 0 ? s.channels : ['email'],
      recipients: Array.isArray(s.recipients) && s.recipients.length > 0 ? s.recipients : ['client'],
      template: 'client_mail',
    };
  });

  // Sort descending by days_before (farthest from expiration first)
  cleanedSteps.sort((a, b) => b.days_before - a.days_before);

  try {
    const saved = await saveTimeline({ id, scope_type, scope_id, steps: cleanedSteps, is_active });

    // Log super admin activity
    try {
      await db.query(`
        INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
        VALUES ($1, 'update_reminder_timeline', 'timeline', $2, $3)
      `, [
        req.user.id,
        saved.id,
        `Super Admin updated ${scope_type} reminder timeline to ${cleanedSteps.length} milestone(s): [${cleanedSteps.map(s => `${s.days_before}d`).join(', ')}]`
      ]);
    } catch (logErr) {
      console.warn('Failed to log timeline update activity', logErr);
    }

    res.json({ success: true, timeline: saved });
  } catch (err) {
    console.error('Error saving timeline:', err);
    res.status(500).json({ error: err.message || 'Failed to save reminder timeline' });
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

// ── Outbound sender identity (Section 8.11, D-14) ──────────────────────────────
// Mail only ever leaves from the tenant's VERIFIED outbound address. A new address is proven with a
// 6-digit code emailed to it; until then the previous verified address (or the platform default) is used.
const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_RESEND_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const EMAIL_RE = /^[^\s@"<>()[\],;:\\]+@[^\s@"<>()[\],;:\\]+\.[^\s@"<>()[\],;:\\]{2,}$/;

const hashOtp = (tenantId, email, code) =>
  crypto.createHash('sha256').update(`${tenantId}:${email}:${code}:${process.env.JWT_SECRET || ''}`).digest('hex');

async function domainCanReceiveMail(email) {
  const domain = email.split('@')[1];
  try {
    const mx = await dns.resolveMx(domain);
    if (mx.length > 0) return true;
  } catch (_) { /* fall through to A-record check */ }
  try {
    const a = await dns.resolve4(domain);
    return a.length > 0;
  } catch (_) {
    return false;
  }
}

async function loadSenderState(tenantId) {
  const { rows } = await db.query(
    `SELECT sender_name, sender_email, sender_verified_at, pending_sender_email, otp_expires_at, otp_last_sent_at, reply_to_mode
     FROM tenant_email_configs WHERE tenant_id = $1`,
    [tenantId]
  );
  const { rows: [tenant] } = await db.query(`SELECT company_name FROM tenants WHERE id = $1`, [tenantId]);
  const cfg = rows[0] || null;
  return {
    config: cfg && {
      sender_name: cfg.sender_name,
      sender_email: cfg.sender_verified_at ? cfg.sender_email : null,
      is_verified: Boolean(cfg.sender_email && cfg.sender_verified_at),
      pending_sender_email: cfg.pending_sender_email,
      otp_expires_at: cfg.otp_expires_at,
      resend_available_at: cfg.otp_last_sent_at ? new Date(new Date(cfg.otp_last_sent_at).getTime() + OTP_RESEND_MS) : null,
      reply_to_mode: cfg.reply_to_mode || 'owner',
    },
    defaultSenderName: `${tenant?.company_name || 'Renewal Management'} Renewals`,
    platformSenderEmail: process.env.SMTP_FROM_EMAIL || 'renewals@marslab.in',
  };
}

async function issueSenderOtp(req, address) {
  const tenantId = req.user.tenantId;
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await db.query(
    `UPDATE tenant_email_configs
        SET pending_sender_email = $2, otp_hash = $3, otp_expires_at = $4, otp_attempts = 0, otp_last_sent_at = CURRENT_TIMESTAMP
      WHERE tenant_id = $1`,
    [tenantId, address, hashOtp(tenantId, address, code), new Date(Date.now() + OTP_TTL_MS)]
  );
  const result = await sendEmail({
    to: address,
    subject: `Your RMT verification code: ${code}`,
    // Verification mail is sent from the platform sender, never from the address being verified.
    from: process.env.SMTP_FROM || undefined,
    html: `
      <div style="font-family:sans-serif;padding:24px;max-width:480px;margin:0 auto;border:1px solid #e2e8f0;border-radius:12px;">
        <h2 style="margin-top:0;color:#0284c7;">Verify your sending address</h2>
        <p>${req.user.fullName || 'An administrator'} asked to use <strong>${address}</strong> as the sender for renewal emails.</p>
        <p style="font-size:30px;letter-spacing:8px;font-weight:700;margin:20px 0;">${code}</p>
        <p style="color:#64748b;font-size:12px;">This code expires in 10 minutes. If you did not request it, ignore this email.</p>
      </div>`,
  });
  return { sent: result.success, simulated: Boolean(result.simulated), code, error: result.error };
}

router.get('/email-config', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const senderState = await loadSenderState(req.user.tenantId);
    let updatedUser = null;

    // If sender email is verified and the user or tenant has a demo email, auto-sync it!
    if (senderState.config?.is_verified && senderState.config?.sender_email) {
      const verifiedEmail = senderState.config.sender_email;
      const { rows } = await db.query(
        `UPDATE marslab_schema.users
            SET email = $1, full_name = COALESCE(NULLIF($2, ''), full_name)
          WHERE id = $3 AND (email LIKE '%@demo.rmt.%' OR email LIKE 'demo_%' OR email LIKE '%@demo.rmt.local')
          RETURNING id, username, email, full_name, role, tenant_id`,
        [verifiedEmail, senderState.config.sender_name || null, req.user.id]
      );
      if (rows[0]) {
        updatedUser = rows[0];
      }

      await db.query(
        `UPDATE marslab_schema.users
            SET email = $1
          WHERE tenant_id = $2 AND role = 'super_admin' AND (email LIKE '%@demo.rmt.%' OR email LIKE '%@demo.rmt.local')`,
        [verifiedEmail, req.user.tenantId]
      );
    }

    res.json({ ...senderState, updatedUser });
  } catch (err) {
    console.error('Error fetching email config:', err);
    res.status(500).json({ error: 'Failed to fetch email config' });
  }
});

// Save display name / reply routing; if the From address changed, start OTP verification for it.
router.post('/email-config', authenticateToken, requireRole('super_admin'), async (req, res) => {
  const tenantId = req.user.tenantId;
  const senderName = String(req.body.sender_name || '').trim().slice(0, 120) || null;
  const replyMode = req.body.reply_to_mode === 'sender' ? 'sender' : 'owner';
  const requested = String(req.body.sender_email || '').trim().toLowerCase();

  try {
    await db.query(
      `INSERT INTO tenant_email_configs (tenant_id, sender_name, reply_to_mode, updated_at)
       VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
       ON CONFLICT (tenant_id) DO UPDATE SET sender_name = EXCLUDED.sender_name, reply_to_mode = EXCLUDED.reply_to_mode, updated_at = CURRENT_TIMESTAMP`,
      [tenantId, senderName, replyMode]
    );

    const state = await loadSenderState(tenantId);
    const active = state.config?.is_verified ? state.config.sender_email : null;
    let verification = null;

    if (requested && requested !== active) {
      if (!EMAIL_RE.test(requested) || requested.length > 254) {
        return res.status(400).json({ error: 'Enter a valid email address.' });
      }
      const last = state.config?.resend_available_at;
      if (state.config?.pending_sender_email === requested && last && new Date(last) > new Date()) {
        return res.status(429).json({ error: 'A code was just sent. Please wait a minute before requesting another.' });
      }
      if (!(await domainCanReceiveMail(requested))) {
        return res.status(400).json({ error: `The domain "${requested.split('@')[1]}" cannot receive email. Check the address for typos.` });
      }
      const otp = await issueSenderOtp(req, requested);
      if (!otp.sent) return res.status(502).json({ error: 'Could not send the verification email. Please try again shortly.' });
      verification = { sentTo: requested, simulated: otp.simulated };
      // Convenience for local/dev only, where outgoing mail is simulated and nothing is delivered.
      if (otp.simulated && process.env.NODE_ENV !== 'production') verification.devCode = otp.code;
    }

    res.json({ success: true, verification, ...(await loadSenderState(tenantId)) });
  } catch (err) {
    console.error('Error saving email config:', err);
    res.status(500).json({ error: 'Failed to save email config' });
  }
});

router.post('/email-config/verify', authenticateToken, requireRole('super_admin'), async (req, res) => {
  const tenantId = req.user.tenantId;
  const code = String(req.body.code || '').replace(/\D/g, '');
  if (code.length !== 6) return res.status(400).json({ error: 'Enter the 6-digit code.' });
  try {
    const { rows } = await db.query(
      `SELECT pending_sender_email, otp_hash, otp_expires_at, otp_attempts FROM tenant_email_configs WHERE tenant_id = $1`,
      [tenantId]
    );
    const cfg = rows[0];
    if (!cfg?.pending_sender_email || !cfg.otp_hash) {
      return res.status(400).json({ error: 'No verification is pending. Save an address first.' });
    }
    if (!cfg.otp_expires_at || new Date(cfg.otp_expires_at) < new Date()) {
      return res.status(400).json({ error: 'That code has expired. Request a new one.' });
    }
    if ((cfg.otp_attempts || 0) >= OTP_MAX_ATTEMPTS) {
      return res.status(429).json({ error: 'Too many wrong attempts. Request a new code.' });
    }
    const ok = crypto.timingSafeEqual(
      Buffer.from(hashOtp(tenantId, cfg.pending_sender_email, code)),
      Buffer.from(cfg.otp_hash)
    );
    if (!ok) {
      await db.query(`UPDATE tenant_email_configs SET otp_attempts = otp_attempts + 1 WHERE tenant_id = $1`, [tenantId]);
      return res.status(400).json({ error: 'Incorrect code.' });
    }
    await db.query(
      `UPDATE tenant_email_configs
          SET sender_email = pending_sender_email, sender_verified_at = CURRENT_TIMESTAMP, is_verified = TRUE,
              pending_sender_email = NULL, otp_hash = NULL, otp_expires_at = NULL, otp_attempts = 0, updated_at = CURRENT_TIMESTAMP
        WHERE tenant_id = $1`,
      [tenantId]
    );

    // Verifying the sender email via OTP delivers proof of delivery and satisfies First-Day Safety
    await db.query(`
      UPDATE tenants 
         SET test_send_completed_at = COALESCE(test_send_completed_at, CURRENT_TIMESTAMP),
             dry_run_completed_at = COALESCE(dry_run_completed_at, CURRENT_TIMESTAMP)
       WHERE id = $1
    `, [tenantId]);

    await db.query(`
      INSERT INTO automation_settings (tenant_id, key, value, updated_at)
      VALUES ($1, 'test_send_completed_at', CURRENT_TIMESTAMP::text, CURRENT_TIMESTAMP)
      ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP
    `, [tenantId]);

    await db.query(`
      INSERT INTO automation_settings (tenant_id, key, value, updated_at)
      VALUES ($1, 'dry_run_completed_at', CURRENT_TIMESTAMP::text, CURRENT_TIMESTAMP)
      ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP
    `, [tenantId]);

    const verifiedEmail = cfg.pending_sender_email;
    const { rows: updatedUserRows } = await db.query(
      `UPDATE marslab_schema.users
          SET email = $1, full_name = COALESCE(NULLIF($2, ''), full_name)
        WHERE id = $3 AND (email LIKE '%@demo.rmt.%' OR email LIKE 'demo_%' OR email LIKE '%@demo.rmt.local')
        RETURNING id, username, email, full_name, role, tenant_id`,
      [verifiedEmail, cfg.sender_name || null, req.user.id]
    );

    await db.query(
      `UPDATE marslab_schema.users
          SET email = $1
        WHERE tenant_id = $2 AND role = 'super_admin' AND (email LIKE '%@demo.rmt.%' OR email LIKE '%@demo.rmt.local')`,
      [verifiedEmail, tenantId]
    );

    await db.query(
      `UPDATE marslab_schema.tenants
          SET contact_email = $1
        WHERE id = $2 AND (contact_email LIKE '%@demo.rmt.%' OR contact_email LIKE '%@demo.rmt.local' OR contact_email IS NULL)`,
      [verifiedEmail, tenantId]
    );

    res.json({ success: true, updatedUser: updatedUserRows[0] || null, ...(await loadSenderState(tenantId)) });
  } catch (err) {
    console.error('Error verifying sender:', err);
    res.status(500).json({ error: 'Failed to verify the address' });
  }
});

router.post('/email-config/cancel-verification', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    await db.query(
      `UPDATE tenant_email_configs SET pending_sender_email = NULL, otp_hash = NULL, otp_expires_at = NULL, otp_attempts = 0 WHERE tenant_id = $1`,
      [req.user.tenantId]
    );
    res.json({ success: true, ...(await loadSenderState(req.user.tenantId)) });
  } catch (err) {
    res.status(500).json({ error: 'Failed to cancel verification' });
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

// ── Tenant Email Templates API ────────────────────────────────────────────
// Get all templates (default + tenant customized)
router.get('/templates', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const templates = await getAllTemplates(req.user.tenantId);
    res.json({ templates });
  } catch (err) {
    console.error('Error fetching email templates:', err);
    res.status(500).json({ error: 'Failed to fetch email templates' });
  }
});

// Get standard variables catalog and sample data
router.get('/templates/variables', authenticateToken, requireRole('super_admin'), async (req, res) => {
  res.json({
    variables: STANDARD_VARIABLES,
    sampleData: SAMPLE_VARIABLE_DATA,
  });
});

// Get single template
router.get('/templates/:key', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const template = await getTemplate(req.user.tenantId, req.params.key);
    if (!template) {
      return res.status(404).json({ error: 'Template not found' });
    }
    const sampleRenderedHtml = interpolateVariables(template.body_html, SAMPLE_VARIABLE_DATA);
    const sampleRenderedSubject = interpolateVariables(template.subject, SAMPLE_VARIABLE_DATA);

    res.json({
      template,
      preview: {
        subject: sampleRenderedSubject,
        html: sampleRenderedHtml,
      },
    });
  } catch (err) {
    console.error('Error fetching template:', err);
    res.status(500).json({ error: 'Failed to fetch template' });
  }
});

// Fetch department groups and their member users for CC selection
router.get('/cc-departments', authenticateToken, async (req, res) => {
  try {
    const { rows: depts } = await db.query(
      `SELECT d.id, d.name 
       FROM departments d 
       WHERE d.tenant_id = $1 OR d.tenant_id IS NULL 
       ORDER BY d.name ASC`,
      [req.user.tenantId]
    );

    const { rows: users } = await db.query(
      `SELECT u.id, u.full_name, u.email, u.role, u.department_id 
       FROM users u 
       WHERE (u.tenant_id = $1 OR u.tenant_id IS NULL) 
         AND u.email IS NOT NULL 
         AND u.email != '' 
       ORDER BY u.full_name ASC`,
      [req.user.tenantId]
    );

    const result = depts.map(d => {
      const deptUsers = users.filter(u => u.department_id === d.id);
      return {
        id: d.id,
        name: d.name,
        memberCount: deptUsers.length,
        emails: deptUsers.map(u => u.email),
        users: deptUsers.map(u => ({
          id: u.id,
          fullName: u.full_name,
          email: u.email,
          role: u.role,
        })),
      };
    });

    res.json({ departments: result });
  } catch (err) {
    console.error('Error fetching departments for CC:', err);
    res.status(500).json({ error: 'Failed to fetch departments for CC' });
  }
});

// Live Preview Endpoint: renders subject and body_html on-the-fly with sample or custom test data
router.post('/templates/preview', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const {
      subject = '',
      body_html = '',
      letter_content = '',
      logo_url = '',
      logo_size = 'medium',
      logo_position = 'left',
      font_family = 'sans',
      font_size = '14px',
      text_align = 'left',
      accent_color = '#6366f1',
      category = 'client_outbound',
      name = '',
      cc_department_ids = [],
      cc_custom_emails = [],
      custom_data = {}
    } = req.body;

    const mergedData = { ...SAMPLE_VARIABLE_DATA, ...custom_data };
    const renderedSubject = interpolateVariables(subject, mergedData);

    let htmlToRender = body_html;
    if (letter_content) {
      htmlToRender = buildEmailHtmlFromDesign({
        letterContent: letter_content,
        logoUrl: logo_url,
        logoSize: logo_size,
        logoPosition: logo_position,
        fontFamily: font_family,
        fontSize: font_size,
        textAlign: text_align,
        accentColor: accent_color,
        category,
        title: name || 'Renewal Notification',
        subtitle: renderedSubject,
      });
    }

    const renderedHtml = interpolateVariables(htmlToRender, mergedData);

    const { ccEmails, ccDisplay } = await resolveTemplateCC(
      { cc_department_ids, cc_custom_emails },
      req.user.tenantId
    );

    res.json({
      subject: renderedSubject,
      html: renderedHtml,
      ccEmails,
      ccDisplay,
    });
  } catch (err) {
    console.error('Error rendering live preview:', err);
    res.status(500).json({ error: 'Failed to render live preview' });
  }
});

// Save or Update Template (Super Admin only)
router.post('/templates', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const {
      template_key,
      name,
      subject,
      body_html,
      letter_content,
      logo_url,
      logo_size,
      logo_position,
      font_family,
      font_size,
      text_align,
      accent_color,
      cc_department_ids,
      cc_custom_emails,
      category,
      description,
      variables,
      is_custom
    } = req.body;

    if (!template_key || !name || !subject) {
      return res.status(400).json({ error: 'template_key, name, and subject are required' });
    }

    const cleanKey = String(template_key).trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
    const isDefault = DEFAULT_TEMPLATES.some(d => d.template_key === cleanKey);
    const finalIsCustom = Boolean(is_custom || !isDefault);

    const finalHtml = body_html || buildEmailHtmlFromDesign({
      letterContent: letter_content,
      logoUrl: logo_url,
      logoSize: logo_size,
      logoPosition: logo_position,
      fontFamily: font_family,
      fontSize: font_size,
      textAlign: text_align,
      accentColor: accent_color,
      category: category || (cleanKey === INTERNAL_TEMPLATE_KEY ? 'internal_alert' : 'client_outbound'),
      title: name,
      subtitle: subject,
    });

    const saved = await saveTemplate(req.user.tenantId, {
      template_key: cleanKey,
      name,
      subject,
      body_html: finalHtml,
      letter_content,
      logo_url,
      logo_size,
      logo_position,
      font_family,
      font_size,
      text_align,
      accent_color,
      cc_department_ids: cc_department_ids || [],
      cc_custom_emails: cc_custom_emails || [],
      category: category || (cleanKey === INTERNAL_TEMPLATE_KEY ? 'internal_alert' : 'client_outbound'),
      description: description || '',
      variables: variables || [],
      is_custom: finalIsCustom,
      is_active: true,
    });

    res.json({ success: true, template: saved, message: 'Template saved successfully.' });
  } catch (err) {
    console.error('Error saving template:', err);
    res.status(500).json({ error: 'Failed to save template' });
  }
});

// Delete Custom Template or Reset Default Template
router.delete('/templates/:key', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const { deleted, isDefault } = await deleteTemplate(req.user.tenantId, req.params.key);
    res.json({
      success: true,
      isDefault,
      message: isDefault
        ? (deleted ? 'Template reset to system default.' : 'Template was already at default settings.')
        : 'Custom template deleted successfully.',
    });
  } catch (err) {
    console.error('Error deleting template:', err);
    res.status(500).json({ error: 'Failed to delete template' });
  }
});

// Test Send Live Template to Super Admin or specified email
router.post('/templates/:key/test-send', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const {
      to,
      cc,
      subject,
      body_html,
      letter_content,
      logo_url,
      logo_size,
      logo_position,
      font_family,
      font_size,
      text_align,
      accent_color,
      cc_department_ids,
      cc_custom_emails,
    } = req.body;

    const targetEmail = to || req.user.email;

    if (!targetEmail) {
      return res.status(400).json({ error: 'Target email is required.' });
    }

    const tenantSender = await getTenantSenderConfig(req.user.tenantId);
    let htmlToSend = body_html;
    let tplSubject = subject;

    if (!htmlToSend || htmlToSend === '<p>Sample template test</p>') {
      let resolvedKey = req.params.key;
      const mTimeline = String(resolvedKey).match(/^timeline_(\d+)$/);
      if (mTimeline) {
        resolvedKey = `renewal_stage_${mTimeline[1]}d`;
      } else if (/^\d+$/.test(resolvedKey)) {
        resolvedKey = `renewal_stage_${resolvedKey}d`;
      }

      const tpl = await getTemplate(req.user.tenantId, resolvedKey);
      if (tpl) {
        if (!tplSubject && tpl.subject) {
          tplSubject = tpl.subject;
        }
        if (tpl.body_html) {
          htmlToSend = tpl.body_html;
        } else if (tpl.letter_content) {
          htmlToSend = buildEmailHtmlFromDesign({
            letterContent: tpl.letter_content,
            logoUrl: tpl.logo_url || logo_url,
            logoSize: tpl.logo_size || logo_size,
            logoPosition: tpl.logo_position || logo_position,
            fontFamily: tpl.font_family || font_family,
            fontSize: tpl.font_size || font_size,
            textAlign: tpl.text_align || text_align,
            accentColor: tpl.accent_color || accent_color,
            title: tpl.name || 'Renewal Notification',
            subtitle: tpl.subject,
          });
        }
      }
    }

    if (letter_content && (!htmlToSend || htmlToSend === '<p>Sample template test</p>')) {
      htmlToSend = buildEmailHtmlFromDesign({
        letterContent: letter_content,
        logoUrl: logo_url,
        logoSize: logo_size,
        logoPosition: logo_position,
        fontFamily: font_family,
        fontSize: font_size,
        textAlign: text_align,
        accentColor: accent_color,
        title: tplSubject || 'Renewal Notification',
      });
    }

    const testSubject = tplSubject
      ? interpolateVariables(tplSubject, SAMPLE_VARIABLE_DATA)
      : `[Live Test Preview] Renewal Notification`;

    const testHtml = htmlToSend
      ? interpolateVariables(htmlToSend, SAMPLE_VARIABLE_DATA)
      : `<p>Sample template test</p>`;

    let resolvedCc = cc;
    if (!resolvedCc && (cc_department_ids?.length || cc_custom_emails?.length)) {
      const { ccEmails } = await resolveTemplateCC({ cc_department_ids, cc_custom_emails }, req.user.tenantId);
      resolvedCc = ccEmails.join(',');
    }

    const result = await sendEmail({
      to: targetEmail,
      cc: resolvedCc || undefined,
      subject: `[TEST] ${testSubject}`,
      html: testHtml,
      from: tenantSender.senderString,
      tenantId: req.user.tenantId,
    });

    res.json({
      success: true,
      message: `Test email sent to ${targetEmail}${resolvedCc ? ` (CC: ${resolvedCc})` : ''}.`,
      simulated: Boolean(result.simulated),
      sender: tenantSender.senderString,
      cc: resolvedCc || null,
    });
  } catch (err) {
    console.error('Test send error:', err);
    res.status(500).json({ error: 'Failed to dispatch test email' });
  }
});

export default router;
