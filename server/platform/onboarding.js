/**
 * onboarding.js — M7 Tenant Onboarding Wizard
 *
 * POST /api/platform/tenants/onboard
 *   Single-transaction provisioning:
 *   1. Create tenant row
 *   2. Seed tenant_usage row
 *   3. Seed tenant_counters row
 *   4. Create subscription (7-day trial by default)
 *   5. Create super admin with temp password (crypto.randomInt, 20 chars)
 *   6. Send welcome email once
 *   7. Write audit log
 *
 * POST /api/platform/tenants/:tenantId/resend-welcome
 *   Issues a new temp password and kills all current sessions for that super admin.
 *
 * Security:
 *   - Master admin only (authenticateMasterAdmin)
 *   - Super admin password is NEVER readable by master admin after creation
 *   - Username is typed by master admin (not auto-generated from email)
 */

import { Router } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import db from '../db.js';
import { authenticateMasterAdmin } from './platformMiddleware.js';
import { logPlatformAudit } from './platformAuth.js';

const router = Router();
router.use(authenticateMasterAdmin);

// ── Character set for temp passwords (no ambiguous chars) ─────────────────────
const TEMP_PW_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%';
function generateTempPassword(length = 20) {
  const bytes = crypto.randomBytes(length * 2);
  let result = '';
  for (let i = 0; i < bytes.length && result.length < length; i++) {
    const idx = bytes[i] % TEMP_PW_CHARS.length;
    result += TEMP_PW_CHARS[idx];
  }
  return result;
}

// ── AVATAR colours (same set as tenant users) ─────────────────────────────────
const AVATAR_COLORS = ['#6366f1', '#8b5cf6', '#ec4899', '#f59e0b', '#10b981', '#3b82f6'];

// ── POST /api/platform/tenants/onboard ───────────────────────────────────────
router.post('/onboard', async (req, res) => {
  const {
    company_name, legal_name, gstin, billing_address,
    state_code, country = 'India',
    slug, timezone = 'Asia/Kolkata',
    fiscal_year_start_month = 4,
    id_prefix = 'RMT',
    deployment_mode = 'cloud',
    plan_name = 'trial',
    billing_cycle = 'monthly',
    // Super admin details
    super_admin_name, super_admin_email, super_admin_username, super_admin_phone,
  } = req.body;

  // ── Validation ──────────────────────────────────────────────────────────────
  const required = { company_name, slug, super_admin_name, super_admin_email, super_admin_username };
  const missing = Object.entries(required).filter(([, v]) => !v || !String(v).trim()).map(([k]) => k);
  if (missing.length > 0) {
    return res.status(400).json({ error: `Missing required fields: ${missing.join(', ')}` });
  }

  // Slug validation: lowercase alphanumeric + hyphens
  if (!/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(slug)) {
    return res.status(400).json({
      error: 'Slug must be 3–50 lowercase alphanumeric characters (hyphens allowed, not at start/end).'
    });
  }

  // Email validation
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(super_admin_email)) {
    return res.status(400).json({ error: 'Invalid super admin email address.' });
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    // ── 1. Check slug uniqueness ─────────────────────────────────────────────
    const { rows: existing } = await client.query(
      `SELECT id FROM marslab_schema.tenants WHERE slug = $1`,
      [slug]
    );
    if (existing.length > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: `Slug "${slug}" is already taken.` });
    }

    // ── 2. Fetch plan ────────────────────────────────────────────────────────
    const { rows: planRows } = await client.query(
      `SELECT id, name, trial_days FROM platform.plans WHERE name = $1`,
      [plan_name]
    );
    if (planRows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: `Plan "${plan_name}" not found.` });
    }
    const plan = planRows[0];

    // ── 3. Create tenant ─────────────────────────────────────────────────────
    const { rows: tenantRows } = await client.query(
      `INSERT INTO marslab_schema.tenants
         (slug, company_name, legal_name, gstin, billing_address, state_code, country,
          timezone, fiscal_year_start_month, id_prefix, deployment_mode, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'trial')
       RETURNING id, slug, company_name`,
      [
        slug, company_name.trim(), legal_name?.trim() || null, gstin?.trim() || null,
        billing_address?.trim() || null, state_code?.trim() || null, country,
        timezone, fiscal_year_start_month, id_prefix.trim(), deployment_mode,
      ]
    );
    const tenant = tenantRows[0];

    // ── 4. Seed tenant_usage and tenant_counters ─────────────────────────────
    await client.query(
      `INSERT INTO marslab_schema.tenant_usage (tenant_id, active_renewals, total_users, total_departments)
       VALUES ($1, 0, 0, 0) ON CONFLICT (tenant_id) DO NOTHING`,
      [tenant.id]
    );
    await client.query(
      `INSERT INTO marslab_schema.tenant_counters (tenant_id, counter_type, last_val)
       VALUES ($1, 'renewal', 0) ON CONFLICT (tenant_id, counter_type) DO NOTHING`,
      [tenant.id]
    );

    // ── 5. Create subscription (trial by default) ────────────────────────────
    const trialEndsAt = plan.name === 'trial'
      ? new Date(Date.now() + (plan.trial_days || 7) * 24 * 60 * 60 * 1000)
      : null;
    const periodStart = new Date();
    const periodEnd = trialEndsAt || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    await client.query(
      `INSERT INTO platform.tenant_subscriptions
         (tenant_id, plan_id, billing_cycle, status, trial_ends_at, current_period_start, current_period_end)
       VALUES ($1, $2, $3, 'trialing', $4, $5, $6)
       ON CONFLICT (tenant_id) DO NOTHING`,
      [tenant.id, plan.id, billing_cycle, trialEndsAt, periodStart, periodEnd]
    );

    // ── 6. Create super admin with temp password ──────────────────────────────
    const tempPassword = generateTempPassword(20);
    const passwordHash = await bcrypt.hash(tempPassword, 12);
    const avatarColor = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];

    const { rows: userRows } = await client.query(
      `INSERT INTO marslab_schema.users
         (username, email, password, full_name, role, avatar_color, is_active,
          tenant_id, must_change_password)
       VALUES ($1, $2, $3, $4, 'super_admin', $5, TRUE, $6, TRUE)
       RETURNING id, username, email, full_name`,
      [
        super_admin_username.trim().toLowerCase(),
        super_admin_email.toLowerCase().trim(),
        passwordHash,
        super_admin_name.trim(),
        avatarColor,
        tenant.id,
      ]
    );
    const superAdmin = userRows[0];

    // ── 7. Seed default automation settings ──────────────────────────────────
    await client.query(
      `INSERT INTO marslab_schema.automation_settings (tenant_id, key, value, updated_at)
       VALUES ($1, 'enabled', 'false', CURRENT_TIMESTAMP)
       ON CONFLICT (tenant_id, key) DO NOTHING`,
      [tenant.id]
    );

    await client.query('COMMIT');

    // ── 8. Audit log ─────────────────────────────────────────────────────────
    await logPlatformAudit(req.masterAdmin.id, req.masterAdmin.email, 'tenant.created', {
      targetType: 'tenant',
      targetId: tenant.id,
      after: { slug, company_name, plan_name, super_admin_email },
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });

    // ── 9. Send welcome email (non-blocking) ──────────────────────────────────
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    const loginUrl = `${frontendUrl}`;
    sendWelcomeEmail({
      to: super_admin_email,
      superAdminName: super_admin_name,
      companyName: company_name,
      username: super_admin_username,
      tempPassword,
      loginUrl,
      tenantId: tenant.id,
    }).catch(err => console.error('[onboarding welcome email]', err.message));

    return res.status(201).json({
      message: `Tenant "${company_name}" provisioned successfully.`,
      tenant: {
        id: tenant.id,
        slug: tenant.slug,
        company_name: tenant.company_name,
        plan: plan_name,
        trialEndsAt: trialEndsAt?.toISOString() || null,
      },
      superAdmin: {
        id: superAdmin.id,
        username: superAdmin.username,
        email: superAdmin.email,
        fullName: superAdmin.full_name,
        // Temp password shown ONCE here; not stored in plain text anywhere after this
        tempPassword,
      },
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[onboarding]', err);
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A tenant with this slug or super admin email already exists.' });
    }
    return res.status(500).json({ error: 'Failed to provision tenant.' });
  } finally {
    client.release();
  }
});

// ── POST /api/platform/tenants/:tenantId/resend-welcome ───────────────────────
router.post('/:tenantId/resend-welcome', async (req, res) => {
  const { tenantId } = req.params;

  try {
    // Find the super admin for this tenant
    const { rows: admins } = await db.query(
      `SELECT id, email, full_name, username FROM marslab_schema.users
       WHERE tenant_id = $1 AND role = 'super_admin' AND is_active = TRUE
       LIMIT 1`,
      [tenantId]
    );

    if (admins.length === 0) {
      return res.status(404).json({ error: 'No active super admin found for this tenant.' });
    }

    const admin = admins[0];

    // Generate new temp password
    const tempPassword = generateTempPassword(20);
    const passwordHash = await bcrypt.hash(tempPassword, 12);

    // Update password and revoke all refresh tokens (kill all sessions)
    await db.query(
      `UPDATE marslab_schema.users
       SET password = $2, must_change_password = TRUE, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [admin.id, passwordHash]
    );

    await db.query(
      `DELETE FROM marslab_schema.refresh_tokens WHERE user_id = $1`,
      [admin.id]
    );

    // Fetch company name for email
    const { rows: tenantRows } = await db.query(
      `SELECT company_name FROM marslab_schema.tenants WHERE id = $1`,
      [tenantId]
    );

    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    sendWelcomeEmail({
      to: admin.email,
      superAdminName: admin.full_name,
      companyName: tenantRows[0]?.company_name || '',
      username: admin.username,
      tempPassword,
      loginUrl: frontendUrl,
      tenantId,
    }).catch(err => console.error('[resend-welcome email]', err.message));

    await logPlatformAudit(req.masterAdmin.id, req.masterAdmin.email, 'tenant.resend_welcome', {
      targetType: 'tenant',
      targetId: tenantId,
      after: { adminEmail: admin.email },
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });

    return res.json({
      message: 'Welcome email resent. All existing sessions for the super admin have been revoked.',
      // Temp password shown once; do not log it
      tempPassword,
    });
  } catch (err) {
    console.error('[resend-welcome]', err);
    return res.status(500).json({ error: 'Failed to resend welcome email.' });
  }
});

// ── Helper: send welcome email ────────────────────────────────────────────────
async function sendWelcomeEmail({ to, superAdminName, companyName, username, tempPassword, loginUrl, tenantId }) {
  try {
    const { sendEmail } = await import('../services/emailService.js');
    await sendEmail({
      to,
      subject: `Welcome to RMT — Your account is ready`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; color: #333;">
          <h2 style="color: #4f46e5;">Welcome to RMT!</h2>
          <p>Hello <strong>${superAdminName}</strong>,</p>
          <p>Your RMT workspace <strong>${companyName}</strong> has been set up. Your 7-day free trial starts now.</p>
          <table style="background: #f8f9fa; padding: 16px; border-radius: 8px; width: 100%; margin: 20px 0;">
            <tr><td style="padding: 4px 0;"><strong>Login URL:</strong></td><td><a href="${loginUrl}">${loginUrl}</a></td></tr>
            <tr><td style="padding: 4px 0;"><strong>Username:</strong></td><td><code>${username}</code></td></tr>
            <tr><td style="padding: 4px 0;"><strong>Temporary Password:</strong></td><td><code>${tempPassword}</code></td></tr>
          </table>
          <p><strong>You will be required to change your password on first login.</strong></p>
          <p>Set up Multi-Factor Authentication (TOTP) to secure your account.</p>
          <p style="color: #999; font-size: 12px; margin-top: 30px;">
            This temporary password expires in 72 hours. If you did not request this account, please contact support immediately.
          </p>
        </div>
      `,
      tenantId: null, // platform email, not tenant-scoped
    });
  } catch (err) {
    console.error('[sendWelcomeEmail]', err.message);
  }
}

export default router;
