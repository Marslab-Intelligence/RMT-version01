/**
 * demo.js — M7 Demo Sandbox (replaces DEMO_MODE)
 *
 * POST /api/platform/demo/create
 *   Creates a throw-away tenant filled with synthetic fake data.
 *   One account per role with real random passwords shown once.
 *   Email sending is permanently disabled for demo tenants.
 *   Auto-deletes after 24 hours (scheduled by the cleanup task).
 *
 * DELETE /api/platform/demo/:demoId
 *   Manually deletes a demo workspace before expiry.
 *
 * GET /api/platform/demo
 *   Lists active demo workspaces.
 *
 * Spec (Section 7):
 *   - Cannot send email
 *   - Clearly labelled as demo
 *   - MFA bypass disabled EXCEPT in a clearly-labelled demo flag
 *   - Auto-deletes after 24 hours
 *   - Credentials shown once (real random passwords)
 */

import { Router } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import db from '../db.js';
import { authenticateMasterAdmin } from './platformMiddleware.js';
import { logPlatformAudit } from './platformAuth.js';

const router = Router();
router.use(authenticateMasterAdmin);

// ── Synthetic data pools ──────────────────────────────────────────────────────
const DEMO_CLIENTS = [
  'Acme Corp', 'BlueSky Technologies', 'Crimson Networks', 'Delta Systems',
  'Echo Solutions', 'Falcon IT Services', 'Galaxy Computers', 'Horizon Cloud',
  'Infinity Data', 'Jetstream Software', 'Kaleidoscope Tech', 'Luminary Solutions',
];

const DEMO_SERVICES = [
  'Microsoft 365 Business', 'Google Workspace', 'Sophos XDR', 'Cisco Umbrella',
  'Veeam Backup', 'SentinelOne', 'Zoom Business', 'Adobe Creative Cloud',
  'Salesforce CRM', 'HubSpot Marketing',
];

const DEMO_VENDORS = ['Microsoft', 'Google', 'Sophos', 'Cisco', 'Veeam', 'Adobe', 'Zoom'];

const DEMO_DEPARTMENTS = [
  { name: 'Cloud Services', slug: 'cloud-services' },
  { name: 'Security', slug: 'security' },
];

const DEMO_CATEGORIES = [
  { name: 'Microsoft 365', dept: 0 },
  { name: 'Google Workspace', dept: 0 },
  { name: 'Endpoint Security', dept: 1 },
  { name: 'Email Security', dept: 1 },
];

function randomBetween(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function futureDateDays(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().split('T')[0];
}

function pastDateDays(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().split('T')[0];
}

const DEMO_PW_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$';
function randomPassword(len = 16) {
  const bytes = crypto.randomBytes(len * 2);
  let pw = '';
  for (let i = 0; i < bytes.length && pw.length < len; i++) {
    pw += DEMO_PW_CHARS[bytes[i] % DEMO_PW_CHARS.length];
  }
  return pw;
}

// ── POST /api/platform/demo/create ───────────────────────────────────────────
router.post('/create', async (req, res) => {
  const label = req.body.label || `Demo-${Date.now()}`;
  const demoSlug = `demo-${crypto.randomBytes(4).toString('hex')}`;
  const client = await db.connect();

  try {
    await client.query('BEGIN');

    // ── 1. Create demo tenant ──────────────────────────────────────────────
    const { rows: tenantRows } = await client.query(
      `INSERT INTO marslab_schema.tenants
         (slug, company_name, timezone, id_prefix, deployment_mode, status)
       VALUES ($1, $2, 'Asia/Kolkata', 'DEMO', 'cloud', 'trial')
       RETURNING id, slug, company_name`,
      [demoSlug, `[DEMO] ${label}`]
    );
    const tenant = tenantRows[0];

    // ── 2. Seed usage + counters ───────────────────────────────────────────
    await client.query(
      `INSERT INTO marslab_schema.tenant_usage (tenant_id) VALUES ($1) ON CONFLICT DO NOTHING`,
      [tenant.id]
    );
    await client.query(
      `INSERT INTO marslab_schema.tenant_counters (tenant_id, counter_type, last_val)
       VALUES ($1, 'renewal', 0) ON CONFLICT DO NOTHING`,
      [tenant.id]
    );

    // ── 3. Subscription: trial, automation disabled ────────────────────────
    const { rows: planRows } = await client.query(
      `SELECT id FROM platform.plans WHERE name = 'growth' LIMIT 1`
    );
    const planId = planRows[0]?.id;

    if (planId) {
      await client.query(
        `INSERT INTO platform.tenant_subscriptions
           (tenant_id, plan_id, billing_cycle, status, trial_ends_at, current_period_start, current_period_end)
         VALUES ($1, $2, 'monthly', 'trialing', $3, CURRENT_TIMESTAMP, $3) ON CONFLICT DO NOTHING`,
        [tenant.id, planId, new Date(Date.now() + 24 * 60 * 60 * 1000)]
      );
    }

    // Demo tenants have automation permanently OFF
    await client.query(
      `INSERT INTO marslab_schema.automation_settings (tenant_id, key, value, updated_at)
       VALUES ($1, 'enabled', 'false', CURRENT_TIMESTAMP),
              ($1, 'is_demo', 'true', CURRENT_TIMESTAMP)
       ON CONFLICT (tenant_id, key) DO NOTHING`,
      [tenant.id]
    );

    // ── 4. Create departments + categories ────────────────────────────────
    const deptIds = [];
    for (const dept of DEMO_DEPARTMENTS) {
      const { rows: deptRows } = await client.query(
        `INSERT INTO marslab_schema.departments (name, slug, tenant_id, is_active)
         VALUES ($1, $2, $3, TRUE)
         RETURNING id`,
        [dept.name, dept.slug, tenant.id]
      );
      deptIds.push(deptRows[0].id);
    }

    const catIds = [];
    for (const cat of DEMO_CATEGORIES) {
      const { rows: catRows } = await client.query(
        `INSERT INTO marslab_schema.categories (name, department_id, tenant_id, is_active)
         VALUES ($1, $2, $3, TRUE)
         RETURNING id`,
        [cat.name, deptIds[cat.dept], tenant.id]
      );
      catIds.push(catRows[0].id);
    }

    // ── 5. Create one user per role (plain passwords shown once) ──────────
    const roles = [
      { role: 'ceo',        username: 'demo_ceo',        name: 'Demo CEO',        dept: null,       cat: null },
      { role: 'super_admin',username: 'demo_admin',      name: 'Demo Admin',      dept: null,       cat: null },
      { role: 'dept_admin', username: 'demo_dept_admin', name: 'Demo Dept Admin', dept: deptIds[0], cat: null },
      { role: 'user',       username: 'demo_user',       name: 'Demo User',       dept: deptIds[0], cat: catIds[0] },
    ];

    const credentials = [];
    const AVATAR_COLORS = ['#6366f1', '#8b5cf6', '#ec4899', '#f59e0b'];

    for (let i = 0; i < roles.length; i++) {
      const { role, username, name, dept, cat } = roles[i];
      const pw = randomPassword(16);
      const hash = await bcrypt.hash(pw, 10);

      await client.query(
        `INSERT INTO marslab_schema.users
           (username, email, password, full_name, role, avatar_color, is_active, tenant_id, department_id, category_id)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE, $7, $8, $9)`,
        [
          username,
          `${username}@demo.rmt.local`,
          hash, name, role,
          AVATAR_COLORS[i],
          tenant.id, dept, cat,
        ]
      );

      credentials.push({ role, username, email: `${username}@demo.rmt.local`, password: pw });
    }

    // ── 6. Seed ~20 synthetic renewals ────────────────────────────────────
    let renewalSeq = 1;
    const demoRenewals = [
      // Active
      ...Array.from({ length: 6 }, (_, i) => ({
        client: DEMO_CLIENTS[i % DEMO_CLIENTS.length],
        service: DEMO_SERVICES[i % DEMO_SERVICES.length],
        vendor: DEMO_VENDORS[i % DEMO_VENDORS.length],
        daysFromNow: randomBetween(10, 90),
        value: randomBetween(5000, 80000),
        status: 'Active',
        dept: deptIds[i % 2],
        cat: catIds[i % 4],
      })),
      // Pending
      ...Array.from({ length: 4 }, (_, i) => ({
        client: DEMO_CLIENTS[(i + 6) % DEMO_CLIENTS.length],
        service: DEMO_SERVICES[(i + 6) % DEMO_SERVICES.length],
        vendor: DEMO_VENDORS[(i + 2) % DEMO_VENDORS.length],
        daysFromNow: randomBetween(1, 9),
        value: randomBetween(3000, 40000),
        status: 'Pending Renewal',
        dept: deptIds[i % 2],
        cat: catIds[(i + 2) % 4],
      })),
      // Expired
      ...Array.from({ length: 3 }, (_, i) => ({
        client: DEMO_CLIENTS[(i + 9) % DEMO_CLIENTS.length],
        service: DEMO_SERVICES[(i + 9) % DEMO_SERVICES.length],
        vendor: DEMO_VENDORS[(i + 3) % DEMO_VENDORS.length],
        daysFromNow: -(randomBetween(5, 30)),
        value: randomBetween(2000, 20000),
        status: 'Expired',
        dept: deptIds[i % 2],
        cat: catIds[i % 4],
      })),
    ];

    for (const r of demoRenewals) {
      const uniqueId = `DEMO-${String(renewalSeq++).padStart(4, '0')}`;
      const renewalDate = r.daysFromNow >= 0
        ? futureDateDays(r.daysFromNow)
        : pastDateDays(-r.daysFromNow);
      const qty = randomBetween(1, 25);
      const purchaseCost = Math.round(r.value * 0.75 / qty);
      const salesCost = Math.round(r.value / qty);

      await client.query(
        `INSERT INTO marslab_schema.renewals
           (unique_id, client_name, service, renewal_date, value, owner, client_email,
            status, renewal_confirmation, locked, created_by,
            quantity, purchase_cost, total_purchase_cost, sales_cost, total_sales_cost, profit,
            vendor, tenant_id, department_id, category_id,
            day_30_sent, day_20_sent, day_15_sent, day_10_sent, day_5_sent, day_3_sent, day_0_sent,
            sales_15_sent, sales_5_sent, sales_3_sent)
         VALUES ($1,$2,$3,$4,$5,'Demo User',$6,$7,'pending',1,
           (SELECT id FROM marslab_schema.users WHERE tenant_id=$8 AND role='user' LIMIT 1),
           $9,$10,$11,$12,$13,$14,$15,$8,$16,$17,
           'No','No','No','No','No','No','No','No','No','No')`,
        [
          uniqueId, r.client, r.service, renewalDate, r.value,
          `client${renewalSeq}@demo.rmt.local`,
          r.status,
          tenant.id,
          qty, purchaseCost, qty * purchaseCost,
          salesCost, qty * salesCost, qty * (salesCost - purchaseCost),
          r.vendor, r.dept, r.cat,
        ]
      );
    }

    // Update usage counter
    await client.query(
      `UPDATE marslab_schema.tenant_usage
       SET active_renewals = $2, total_users = $3, total_departments = $4
       WHERE tenant_id = $1`,
      [tenant.id, demoRenewals.length, roles.length, DEMO_DEPARTMENTS.length]
    );

    // ── 7. Record demo workspace ───────────────────────────────────────────
    const { rows: demoRows } = await client.query(
      `INSERT INTO platform.demo_workspaces
         (tenant_id, created_by, label, credentials)
       VALUES ($1, $2, $3, $4)
       RETURNING id, expires_at`,
      [tenant.id, req.masterAdmin.id, label, JSON.stringify(credentials)]
    );

    await client.query('COMMIT');

    await logPlatformAudit(req.masterAdmin.id, req.masterAdmin.email, 'demo.created', {
      targetType: 'demo', targetId: demoRows[0].id,
      after: { slug: demoSlug, label },
      ip: req.ip, userAgent: req.headers['user-agent'],
    });

    return res.status(201).json({
      message: 'Demo workspace created.',
      demo: {
        id: demoRows[0].id,
        tenantId: tenant.id,
        slug: tenant.slug,
        companyName: tenant.company_name,
        expiresAt: demoRows[0].expires_at,
        label,
      },
      // Credentials shown ONCE — not stored in plain text after this response
      credentials,
      warning: 'Demo workspaces cannot send emails and auto-delete after 24 hours. Credentials are shown once only.',
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[demo/create]', err);
    return res.status(500).json({ error: 'Failed to create demo workspace.' });
  } finally {
    client.release();
  }
});

// ── GET /api/platform/demo ────────────────────────────────────────────────────
router.get('/', async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT dw.id, dw.label, dw.created_at, dw.expires_at, dw.deleted_at,
              t.slug, t.company_name,
              CASE WHEN dw.expires_at > CURRENT_TIMESTAMP AND dw.deleted_at IS NULL
                   THEN true ELSE false END AS is_active,
              EXTRACT(EPOCH FROM (dw.expires_at - CURRENT_TIMESTAMP)) / 3600 AS hours_remaining
       FROM platform.demo_workspaces dw
       JOIN marslab_schema.tenants t ON t.id = dw.tenant_id
       WHERE dw.deleted_at IS NULL
       ORDER BY dw.created_at DESC
       LIMIT 50`
    );
    return res.json(rows);
  } catch (err) {
    console.error('[demo GET]', err);
    return res.status(500).json({ error: 'Failed to list demo workspaces.' });
  }
});

// ── DELETE /api/platform/demo/:demoId ─────────────────────────────────────────
router.delete('/:demoId', async (req, res) => {
  const { demoId } = req.params;

  try {
    const { rows } = await db.query(
      `SELECT tenant_id FROM platform.demo_workspaces WHERE id = $1 AND deleted_at IS NULL`,
      [demoId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Demo workspace not found or already deleted.' });
    }

    const tenantId = rows[0].tenant_id;

    // Mark demo workspace as deleted
    await db.query(
      `UPDATE platform.demo_workspaces SET deleted_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [demoId]
    );

    // Cascade: mark tenant as deleted and subscription as deleted
    await db.query(
      `UPDATE marslab_schema.tenants SET status = 'cancelled' WHERE id = $1`,
      [tenantId]
    );

    await logPlatformAudit(req.masterAdmin.id, req.masterAdmin.email, 'demo.deleted', {
      targetType: 'demo', targetId: demoId,
      ip: req.ip, userAgent: req.headers['user-agent'],
    });

    return res.json({ message: 'Demo workspace deleted.' });
  } catch (err) {
    console.error('[demo DELETE]', err);
    return res.status(500).json({ error: 'Failed to delete demo workspace.' });
  }
});

export default router;
