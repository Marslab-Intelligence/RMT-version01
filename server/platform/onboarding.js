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
import { runWithTenantContext } from '../context/tenantContext.js';
import { applyTemplate } from '../services/domain/service.js';
import { issueSession } from '../routes/auth.js';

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
  const cleanSlug = String(slug || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-');

  const required = { company_name, slug: cleanSlug, super_admin_name, super_admin_email, super_admin_username };
  const missing = Object.entries(required).filter(([, v]) => !v || !String(v).trim()).map(([k]) => k);
  if (missing.length > 0) {
    return res.status(400).json({ error: `Missing required fields: ${missing.join(', ')}` });
  }

  // Slug validation: lowercase alphanumeric + hyphens
  if (!cleanSlug || !/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(cleanSlug)) {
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
      [cleanSlug]
    );
    if (existing.length > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: `Slug "${cleanSlug}" is already taken.` });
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
        cleanSlug, company_name.trim(), legal_name?.trim() || null, gstin?.trim() || null,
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

    // ── 6. Create super admin with invitation token for password setup ───────
    const rawInviteToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawInviteToken).digest('hex');
    const placeholderPassword = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);
    const avatarColor = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];

    const { rows: userRows } = await client.query(
      `INSERT INTO marslab_schema.users
         (username, email, password, full_name, role, avatar_color, is_active,
          tenant_id, must_change_password, invitation_token_hash, invitation_expires_at)
       VALUES ($1, $2, $3, $4, 'super_admin', $5, TRUE, $6, TRUE, $7, CURRENT_TIMESTAMP + INTERVAL '72 hours')
       RETURNING id, username, email, full_name`,
      [
        super_admin_username.trim().toLowerCase(),
        super_admin_email.toLowerCase().trim(),
        placeholderPassword,
        super_admin_name.trim(),
        avatarColor,
        tenant.id,
        tokenHash,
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

    // ── 7a. Seed industry template and domain setup if specified ──────────────
    const industryKey = req.body.industry || 'software';
    try {
      await runWithTenantContext({ tenantId: tenant.id, userId: superAdmin.id }, async () => {
        await applyTemplate(industryKey, { replace: true, userId: superAdmin.id });
      });
    } catch (templateErr) {
      console.warn('[onboarding] applyTemplate warning:', templateErr.message);
    }

    // ── 7b. Apply custom terminology overrides if provided ───────────────────
    if (req.body.terminology && typeof req.body.terminology === 'object') {
      try {
        await client.query(
          `UPDATE marslab_schema.tenant_config
           SET terminology = terminology || $2::jsonb, updated_at = NOW()
           WHERE tenant_id = $1`,
          [tenant.id, JSON.stringify(req.body.terminology)]
        );
      } catch (termErr) {
        console.warn('[onboarding] terminology override warning:', termErr.message);
      }
    }

    // ── 7c. Seed client-requested departments ────────────────────────────────
    const requestedDepts = Array.isArray(req.body.departments) && req.body.departments.length > 0
      ? req.body.departments
      : ['Cloud Services', 'Cybersecurity', 'Managed Infrastructure'];
    
    for (const deptName of requestedDepts) {
      if (typeof deptName === 'string' && deptName.trim()) {
        const dName = deptName.trim();
        const dSlug = dName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'dept';
        await client.query(
          `INSERT INTO marslab_schema.departments (name, slug, is_active, tenant_id, created_by)
           VALUES ($1, $2, TRUE, $3, $4)
           ON CONFLICT DO NOTHING`,
          [dName, dSlug, tenant.id, superAdmin.id]
        );
      }
    }

    // ── 7d. Seed client-requested custom renewal fields ──────────────────────
    if (Array.isArray(req.body.custom_fields) && req.body.custom_fields.length > 0) {
      let fPos = 10;
      for (const f of req.body.custom_fields) {
        if (f?.key && f?.label) {
          await client.query(
            `INSERT INTO marslab_schema.custom_field_defs
               (tenant_id, entity, key, label, type, options, required, show_in_list, position, active)
             VALUES ($1, 'renewal', $2, $3, $4, $5, $6, $7, $8, TRUE)
             ON CONFLICT (tenant_id, entity, key) DO UPDATE
               SET label = EXCLUDED.label, type = EXCLUDED.type, options = EXCLUDED.options`,
            [
              tenant.id,
              String(f.key).toLowerCase().replace(/[^a-z0-9_]/g, ''),
              String(f.label).trim(),
              f.type || 'text',
              JSON.stringify(Array.isArray(f.options) ? f.options : []),
              Boolean(f.required),
              Boolean(f.show_in_list),
              fPos++
            ]
          );
        }
      }
    }

    // ── 7e. Configure enterprise SSO if requested ────────────────────────────
    let configuredSso = null;
    if (req.body.sso_config && req.body.sso_config.enabled) {
      const sso = req.body.sso_config;
      const ssoType = ['oidc', 'saml', 'ldap'].includes(sso.type) ? sso.type : 'oidc';
      const ssoName = sso.name || `${company_name} Enterprise Sign-In (${ssoType.toUpperCase()})`;
      const domains = Array.isArray(sso.domains) && sso.domains.length > 0
        ? sso.domains.map(d => String(d).trim().toLowerCase())
        : [cleanSlug + '.com'];
      
      const configPayload = ssoType === 'oidc'
        ? {
            issuer: sso.issuer || 'https://login.microsoftonline.com/common/v2.0',
            clientId: sso.clientId || 'client-id-placeholder',
            scopes: 'openid email profile',
            authMethod: 'post'
          }
        : ssoType === 'saml'
        ? {
            entryPoint: sso.entryPoint || 'https://login.microsoftonline.com/saml2',
            idpCert: sso.idpCert || 'CERTIFICATE_PLACEHOLDER',
            nameIdFormat: 'urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress',
            mailAttr: 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress'
          }
        : {
            url: sso.ldapUrl || 'ldap://ldap.company.com:389',
            baseDn: sso.baseDn || 'dc=company,dc=com'
          };

      const { rows: ssoRows } = await client.query(
        `INSERT INTO marslab_schema.sso_providers
           (tenant_id, type, name, domains, jit, default_role, config, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, type, name, domains, jit, default_role`,
        [
          tenant.id,
          ssoType,
          ssoName,
          domains,
          sso.jit !== false,
          sso.defaultRole || 'user',
          JSON.stringify(configPayload),
          superAdmin.id
        ]
      );
      configuredSso = ssoRows[0];
    }

    // ── 7f. Mark setup guide / onboarding completed in tenant_config ─────────
    await client.query(
      `UPDATE marslab_schema.tenant_config
       SET onboarding = $2::jsonb, updated_at = NOW()
       WHERE tenant_id = $1`,
      [
        tenant.id,
        JSON.stringify({
          status: 'completed',
          completedAt: new Date().toISOString(),
          configuredBy: 'master_admin',
          source: 'master_console_onboarding',
          industry: industryKey,
          departmentsCount: requestedDepts.length,
          ssoConfigured: Boolean(configuredSso)
        })
      ]
    );

    await client.query('COMMIT');

    // ── 8. Audit log ─────────────────────────────────────────────────────────
    await logPlatformAudit(req.masterAdmin.id, req.masterAdmin.email, 'tenant.created', {
      targetType: 'tenant',
      targetId: tenant.id,
      after: { slug: cleanSlug, company_name, plan_name, super_admin_email, industry: industryKey },
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });

    // ── 9. Send welcome invitation email (non-blocking) ──────────────────────
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3001';
    const setPasswordUrl = `${frontendUrl}/set-password?token=${rawInviteToken}`;
    sendWelcomeEmail({
      to: super_admin_email,
      superAdminName: super_admin_name,
      companyName: company_name,
      username: super_admin_username,
      setPasswordUrl,
      tenantId: tenant.id,
    }).catch(err => console.error('[onboarding welcome email]', err.message));

    return res.status(201).json({
      message: `Tenant "${company_name}" provisioned successfully. Activation email sent to ${super_admin_email}.`,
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
        setPasswordUrl,
        inviteToken: rawInviteToken,
      },
      super_admin: {
        id: superAdmin.id,
        username: superAdmin.username,
        email: superAdmin.email,
        fullName: superAdmin.full_name,
        setPasswordUrl,
        inviteToken: rawInviteToken,
      },
      dossier: {
        workspaceUrl: `${frontendUrl}`,
        slug: tenant.slug,
        companyName: company_name,
        industry: industryKey,
        departments: requestedDepts,
        superAdmin: {
          username: superAdmin.username,
          email: superAdmin.email,
          fullName: superAdmin.full_name,
          setPasswordUrl,
        },
        sso: configuredSso ? {
          type: configuredSso.type,
          name: configuredSso.name,
          domains: configuredSso.domains,
          spMetadataUrl: `${frontendUrl}/api/auth/sso/saml/${configuredSso.id}/metadata`,
          spAcsUrl: `${frontendUrl}/api/auth/sso/saml/${configuredSso.id}/callback`,
          spEntityId: `${frontendUrl}/api/auth/sso/saml/${configuredSso.id}`,
        } : null,
        plan: plan_name,
        billingCycle: billing_cycle,
        readinessScore: 100,
      }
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

    // Generate new invitation token for password setup
    const rawInviteToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawInviteToken).digest('hex');

    // Update invitation token, require password change, and revoke all refresh tokens (kill all sessions)
    await db.query(
      `UPDATE marslab_schema.users
       SET invitation_token_hash = $2,
           invitation_expires_at = CURRENT_TIMESTAMP + INTERVAL '72 hours',
           must_change_password = TRUE,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [admin.id, tokenHash]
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

    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3001';
    const setPasswordUrl = `${frontendUrl}/set-password?token=${rawInviteToken}`;
    sendWelcomeEmail({
      to: admin.email,
      superAdminName: admin.full_name,
      companyName: tenantRows[0]?.company_name || '',
      username: admin.username,
      setPasswordUrl,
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
      message: `Activation email resent to ${admin.email}. All existing sessions have been revoked.`,
      setPasswordUrl,
      inviteToken: rawInviteToken,
    });
  } catch (err) {
    console.error('[resend-welcome]', err);
    return res.status(500).json({ error: 'Failed to resend welcome email.' });
  }
});

// ── Helper: send welcome email ────────────────────────────────────────────────
async function sendWelcomeEmail({ to, superAdminName, companyName, username, setPasswordUrl, tenantId }) {
  try {
    const { sendEmail } = await import('../services/emailService.js');
    const sender = process.env.SMTP_FROM || '"Sameerul Rahman (MarsLab)" <sameerulrahman.f@marslab.work>';
    await sendEmail({
      to,
      from: sender,
      replyTo: 'sameerulrahman.f@marslab.work',
      subject: `Welcome to RMT — Activate Your Workspace for ${companyName}`,
      html: `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #0b0b0e; color: #f4f4f5; margin: 0; padding: 24px; }
            .card { max-width: 580px; margin: 0 auto; background: #121217; border: 1px solid rgba(255,255,255,0.1); border-radius: 16px; padding: 32px; box-shadow: 0 10px 40px rgba(0,0,0,0.5); }
            .logo-bar { text-align: center; margin-bottom: 24px; border-bottom: 1px solid rgba(255,255,255,0.06); padding-bottom: 18px; }
            .title { font-size: 20px; font-weight: 700; color: #ffffff; margin-bottom: 12px; }
            .content { font-size: 14px; line-height: 1.6; color: #d4d4d8; }
            .info-box { background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 18px; margin: 24px 0; }
            .info-row { display: flex; justify-content: space-between; padding: 6px 0; font-size: 13px; }
            .info-label { color: #a1a1aa; }
            .info-val { font-weight: 600; color: #ffffff; font-family: monospace; }
            .btn-wrap { text-align: center; margin: 32px 0 24px; }
            .btn { display: inline-block; background: linear-gradient(135deg, #7c3aed, #4f46e5); color: #ffffff !important; text-decoration: none; padding: 14px 32px; border-radius: 10px; font-weight: 600; font-size: 15px; box-shadow: 0 4px 20px rgba(124,58,237,0.35); }
            .footer { font-size: 12px; color: #71717a; text-align: center; margin-top: 28px; border-top: 1px solid rgba(255,255,255,0.06); padding-top: 18px; }
            .alt-link { word-break: break-all; color: #a78bfa; font-size: 12px; }
          </style>
        </head>
        <body>
          <div class="card">
            <div class="logo-bar">
              <h2 style="margin: 0; color: #a855f7; letter-spacing: 1px; font-size: 22px;">MARSLAB</h2>
              <p style="margin: 4px 0 0; font-size: 12px; color: #a1a1aa;">Renewal Management Tracker</p>
            </div>
            <div class="title">Welcome to MarsLab RMT</div>
            <div class="content">
              <p>Hello <strong>${superAdminName}</strong>,</p>
              <p>Your client workspace for <strong>${companyName}</strong> has been provisioned on the MarsLab platform.</p>
              <p>To begin managing your client renewals, departments, and team operations, please click below to set up your account password:</p>
            </div>
            <div class="btn-wrap">
              <a href="${setPasswordUrl}" class="btn" target="_blank" style="color: #ffffff;">Set Your Password & Access Workspace</a>
            </div>
            <div class="info-box">
              <div class="info-row">
                <span class="info-label">Organization:</span>
                <span class="info-val">${companyName}</span>
              </div>
              <div class="info-row">
                <span class="info-label">Assigned Username:</span>
                <span class="info-val">${username}</span>
              </div>
              <div class="info-row">
                <span class="info-label">Assigned Role:</span>
                <span class="info-val" style="color: #c084fc;">Super Admin</span>
              </div>
            </div>
            <div class="content">
              <p style="font-size: 12px; color: #a1a1aa;">
                If the button above does not work, copy and paste this link into your browser:<br/>
                <a href="${setPasswordUrl}" class="alt-link">${setPasswordUrl}</a>
              </p>
            </div>
            <div class="footer">
              This activation link is valid for 72 hours.<br/>
              Sent by Sameerul Rahman &bull; MarsLab Intelligence (<a href="mailto:sameerulrahman.f@marslab.work" style="color:#a78bfa; text-decoration:none;">sameerulrahman.f@marslab.work</a>)
            </div>
          </div>
        </body>
        </html>
      `,
      tenantId: null,
    });
  } catch (err) {
    console.error('[sendWelcomeEmail]', err.message);
  }
}

// ── GET /api/platform/tenants/:tenantId/setup-dossier ─────────────────────────
router.get('/:tenantId/setup-dossier', async (req, res) => {
  const { tenantId } = req.params;
  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3001';

  try {
    // 1. Fetch tenant & subscription
    const { rows: tRows } = await db.query(
      `SELECT t.id, t.company_name, t.legal_name, t.slug, t.gstin, t.timezone, t.id_prefix,
              t.deployment_mode, t.status, ts.status AS sub_status, ts.billing_cycle, p.name AS plan_name,
              p.display_name AS plan_display_name
       FROM marslab_schema.tenants t
       LEFT JOIN platform.tenant_subscriptions ts ON ts.tenant_id = t.id
       LEFT JOIN platform.plans p ON p.id = ts.plan_id
       WHERE t.id = $1`,
      [tenantId]
    );

    if (tRows.length === 0) {
      return res.status(404).json({ error: 'Tenant not found.' });
    }
    const tenant = tRows[0];

    // 2. Fetch super admin
    const { rows: aRows } = await db.query(
      `SELECT id, username, email, full_name, locked_until, invitation_expires_at, created_at
       FROM marslab_schema.users
       WHERE tenant_id = $1 AND role = 'super_admin' AND is_active = TRUE
       ORDER BY created_at ASC LIMIT 1`,
      [tenantId]
    );
    const superAdmin = aRows[0] || null;

    // 3. Fetch domain / business config
    const { rows: cfgRows } = await db.query(
      `SELECT industry, terminology, onboarding FROM marslab_schema.tenant_config WHERE tenant_id = $1`,
      [tenantId]
    );
    const config = cfgRows[0] || {};

    // 4. Fetch departments
    const { rows: deptRows } = await db.query(
      `SELECT id, name, slug, is_active FROM marslab_schema.departments WHERE tenant_id = $1 ORDER BY id ASC`,
      [tenantId]
    );

    // 5. Fetch custom fields
    const { rows: fieldRows } = await db.query(
      `SELECT id, key, label, type, options, required, show_in_list, position
       FROM marslab_schema.custom_field_defs WHERE tenant_id = $1 AND active = TRUE ORDER BY position ASC`,
      [tenantId]
    );

    // 6. Fetch SSO providers
    const { rows: ssoRows } = await db.query(
      `SELECT id, type, name, enabled, domains, jit, default_role, config, created_at
       FROM marslab_schema.sso_providers WHERE tenant_id = $1 ORDER BY created_at ASC`,
      [tenantId]
    );

    const ssoFormatted = ssoRows.map(p => ({
      id: p.id,
      type: p.type,
      name: p.name,
      enabled: p.enabled,
      domains: p.domains || [],
      jit: p.jit,
      defaultRole: p.default_role,
      spMetadataUrl: `${frontendUrl}/api/auth/sso/saml/${p.id}/metadata`,
      spAcsUrl: `${frontendUrl}/api/auth/sso/saml/${p.id}/callback`,
      spEntityId: `${frontendUrl}/api/auth/sso/saml/${p.id}`,
    }));

    // Readiness checklist
    const readiness = {
      workspaceProvisioned: Boolean(tenant.id),
      superAdminAssigned: Boolean(superAdmin?.email),
      industryConfigured: Boolean(config.industry),
      departmentsConfigured: deptRows.length > 0,
      customAttributesConfigured: fieldRows.length > 0,
      ssoConfigured: ssoFormatted.length > 0,
      score: [
        Boolean(tenant.id),
        Boolean(superAdmin?.email),
        Boolean(config.industry),
        deptRows.length > 0,
        ssoFormatted.length > 0,
      ].filter(Boolean).length * 20,
    };

    const normalizedAdmin = superAdmin ? {
      ...superAdmin,
      name: superAdmin.full_name || superAdmin.username,
    } : null;

    return res.json({
      tenant,
      superAdmin: normalizedAdmin,
      super_admin: normalizedAdmin,
      domain: {
        industry: config.industry || 'software',
        terminology: config.terminology || {},
        onboarding: config.onboarding || {},
        departments: deptRows,
        customFields: fieldRows,
      },
      domain_config: {
        industry: config.industry || 'software',
        terminology: config.terminology || {},
        onboarding: config.onboarding || {},
      },
      departments: deptRows,
      custom_fields: fieldRows,
      sso: ssoFormatted[0] || null,
      sso_providers: ssoFormatted,
      readiness_score: readiness.score,
      readiness,
      handoverPacket: {
        workspaceUrl: `${frontendUrl}`,
        slug: tenant.slug,
        companyName: tenant.company_name,
        superAdminEmail: superAdmin?.email,
        superAdminUsername: superAdmin?.username,
        departments: deptRows.map(d => d.name),
        ssoCount: ssoFormatted.length,
      }
    });
  } catch (err) {
    console.error('[setup-dossier]', err);
    return res.status(500).json({ error: 'Failed to fetch client setup dossier.' });
  }
});

// ── POST /api/platform/tenants/:tenantId/impersonate ───────────────────────────
router.post('/:tenantId/impersonate', async (req, res) => {
  const { tenantId } = req.params;

  try {
    const { rows: admins } = await db.query(
      `SELECT id, username, email, full_name, role, tenant_id, department_id, category_id, must_change_password
       FROM marslab_schema.users
       WHERE tenant_id = $1 AND role = 'super_admin' AND is_active = TRUE
       LIMIT 1`,
      [tenantId]
    );

    if (admins.length === 0) {
      return res.status(404).json({ error: 'No active Super Admin account found for this tenant.' });
    }

    const admin = admins[0];
    const impersonationToken = issueSession(admin);

    await logPlatformAudit(req.masterAdmin.id, req.masterAdmin.email, 'tenant.impersonate', {
      targetType: 'tenant',
      targetId: tenantId,
      after: { adminEmail: admin.email, adminUsername: admin.username },
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });

    return res.json({
      token: impersonationToken,
      user: admin,
      redirectUrl: '/',
      message: `Impersonation session created for ${admin.full_name} (${admin.username}).`
    });
  } catch (err) {
    console.error('[impersonate]', err);
    return res.status(500).json({ error: 'Failed to generate impersonation session.' });
  }
});

// ── PUT /api/platform/tenants/:tenantId/setup-business ────────────────────────
router.put('/:tenantId/setup-business', async (req, res) => {
  const { tenantId } = req.params;
  const { industry, terminology, departments, custom_fields } = req.body || {};

  try {
    // 1. Fetch super admin id
    const { rows: admins } = await db.query(
      `SELECT id FROM marslab_schema.users WHERE tenant_id = $1 AND role = 'super_admin' LIMIT 1`,
      [tenantId]
    );
    const adminId = admins[0]?.id || null;

    // 2. Apply template if requested
    if (industry) {
      try {
        await runWithTenantContext({ tenantId, userId: adminId }, async () => {
          await applyTemplate(industry, { replace: false, userId: adminId });
        });
      } catch (e) {
        console.warn('[setup-business] applyTemplate warning:', e.message);
      }
    }

    // 3. Update or upsert terminology & industry
    const termJson = JSON.stringify(terminology && typeof terminology === 'object' ? terminology : {});
    const indVal = industry || 'software';
    await db.query(
      `INSERT INTO marslab_schema.tenant_config (tenant_id, industry, terminology, features, onboarding, seeded, updated_at)
       VALUES ($1, $2, $3::jsonb, '{}'::jsonb, '{}'::jsonb, TRUE, NOW())
       ON CONFLICT (tenant_id) DO UPDATE
         SET industry = COALESCE(EXCLUDED.industry, marslab_schema.tenant_config.industry),
             terminology = COALESCE(marslab_schema.tenant_config.terminology, '{}'::jsonb) || EXCLUDED.terminology,
             updated_at = NOW()`,
      [tenantId, indVal, termJson]
    );

    // 4. Seed new departments
    if (Array.isArray(departments) && departments.length > 0) {
      for (const dName of departments) {
        if (typeof dName === 'string' && dName.trim()) {
          const name = dName.trim();
          const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'dept';
          await db.query(
            `INSERT INTO marslab_schema.departments (name, slug, is_active, tenant_id, created_by)
             VALUES ($1, $2, TRUE, $3, $4)
             ON CONFLICT DO NOTHING`,
            [name, slug, tenantId, adminId]
          );
        }
      }
    }

    // 5. Add custom fields
    if (Array.isArray(custom_fields) && custom_fields.length > 0) {
      let pos = 20;
      for (const f of custom_fields) {
        if (f?.key && f?.label) {
          await db.query(
            `INSERT INTO marslab_schema.custom_field_defs
               (tenant_id, entity, key, label, type, options, required, show_in_list, position, active)
             VALUES ($1, 'renewal', $2, $3, $4, $5, $6, $7, $8, TRUE)
             ON CONFLICT (tenant_id, entity, key) DO UPDATE
               SET label = EXCLUDED.label, options = EXCLUDED.options`,
            [
              tenantId,
              String(f.key).toLowerCase().replace(/[^a-z0-9_]/g, ''),
              String(f.label).trim(),
              f.type || 'text',
              JSON.stringify(Array.isArray(f.options) ? f.options : []),
              Boolean(f.required),
              Boolean(f.show_in_list),
              pos++
            ]
          );
        }
      }
    }

    await logPlatformAudit(req.masterAdmin.id, req.masterAdmin.email, 'tenant.business_setup', {
      targetType: 'tenant',
      targetId: tenantId,
      after: { industry, departmentsCount: departments?.length },
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });

    return res.json({ success: true, message: 'Business setup updated successfully.' });
  } catch (err) {
    console.error('[setup-business]', err);
    return res.status(500).json({ error: 'Failed to update business configuration.' });
  }
});

// ── POST /api/platform/tenants/:tenantId/setup-sso ─────────────────────────────
router.post('/:tenantId/setup-sso', async (req, res) => {
  const { tenantId } = req.params;
  const {
    type = 'oidc',
    name,
    domains,
    defaultRole = 'user',
    config = {},
    jit = true,
    enabled = true,
    client_id,
    discovery_url,
    entity_id,
    sso_url
  } = req.body || {};

  try {
    const { rows: admins } = await db.query(
      `SELECT id FROM marslab_schema.users WHERE tenant_id = $1 AND role = 'super_admin' LIMIT 1`,
      [tenantId]
    );
    const adminId = admins[0]?.id || null;

    const cleanD = Array.isArray(domains) && domains.length > 0
      ? domains.map(d => String(d).trim().toLowerCase())
      : ['company.com'];

    const providerConfig = {
      ...config,
      ...(client_id ? { client_id } : {}),
      ...(discovery_url ? { discovery_url } : {}),
      ...(entity_id ? { entity_id } : {}),
      ...(sso_url ? { sso_url } : {}),
    };

    // Check if an existing sso provider exists for this tenant
    const { rows: existing } = await db.query(
      `SELECT id FROM marslab_schema.sso_providers WHERE tenant_id = $1 LIMIT 1`,
      [tenantId]
    );

    let providerId;
    if (existing.length > 0) {
      providerId = existing[0].id;
      await db.query(
        `UPDATE marslab_schema.sso_providers
         SET type = $2, name = $3, domains = $4, jit = $5, default_role = $6, config = $7, enabled = $8
         WHERE id = $1`,
        [
          providerId,
          type,
          name || `SSO Provider (${type.toUpperCase()})`,
          cleanD,
          jit !== false,
          defaultRole,
          JSON.stringify(providerConfig),
          enabled !== false
        ]
      );
    } else {
      const { rows: [p] } = await db.query(
        `INSERT INTO marslab_schema.sso_providers
           (tenant_id, type, name, domains, jit, default_role, config, enabled, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id`,
        [
          tenantId,
          type,
          name || `SSO Provider (${type.toUpperCase()})`,
          cleanD,
          jit !== false,
          defaultRole,
          JSON.stringify(providerConfig),
          enabled !== false,
          adminId
        ]
      );
      providerId = p.id;
    }

    const { rows: [providerRecord] } = await db.query(
      `SELECT id, type, name, domains, jit, default_role, config, enabled, created_at
       FROM marslab_schema.sso_providers WHERE id = $1`,
      [providerId]
    );

    await logPlatformAudit(req.masterAdmin.id, req.masterAdmin.email, 'tenant.sso_configured', {
      targetType: 'tenant',
      targetId: tenantId,
      after: { ssoId: providerId, type, domains: cleanD },
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    });

    return res.status(200).json({ success: true, provider: providerRecord });
  } catch (err) {
    console.error('[setup-sso]', err);
    return res.status(500).json({ error: 'Failed to configure SSO provider.' });
  }
});

export default router;
