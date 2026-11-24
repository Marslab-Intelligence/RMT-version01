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
  { name: 'Microsoft 365', slug: 'microsoft-365', dept: 0 },
  { name: 'Google Workspace', slug: 'google-workspace', dept: 0 },
  { name: 'Endpoint Security', slug: 'endpoint-security', dept: 1 },
  { name: 'Email Security', slug: 'email-security', dept: 1 },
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

/**
 * Creates a sandbox tenant with synthetic data. `admin` may be null (auto-provisioning by the
 * demo instance itself). Throws on failure after rolling back.
 */
export async function createDemoWorkspace(label, admin = null, ctx = {}) {
  label = label || `Demo-${Date.now()}`;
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
       VALUES ($1, 'email_automation', 'stop', CURRENT_TIMESTAMP),
              ($1, 'enabled', 'false', CURRENT_TIMESTAMP),
              ($1, 'is_demo', 'true', CURRENT_TIMESTAMP)
       ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP`,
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
        `INSERT INTO marslab_schema.categories (name, slug, department_id, tenant_id, is_active)
         VALUES ($1, $2, $3, $4, TRUE)
         RETURNING id`,
        [cat.name, cat.slug, deptIds[cat.dept], tenant.id]
      );
      catIds.push(catRows[0].id);
    }

    // ── 5. Create one user per role (plain passwords shown once) ──────────
    const roles = [
      { role: 'ceo',        username: 'demo_ceo',        name: 'Demo CEO',        dept: null,       cat: null },
      { role: 'super_admin',username: 'demo_admin',      name: 'Demo Admin',      dept: null,       cat: null },
      { role: 'dept_admin', username: 'demo_dept_admin', name: 'Demo Dept Admin', dept: deptIds[0], cat: null },
      { role: 'user',       username: 'demo_user',       name: 'Demo User',       dept: deptIds[0], cat: null },
      { role: 'infra_manager', username: 'demo_infra',    name: 'Demo Infra Manager', dept: null,    cat: null },
    ];

    const credentials = [];
    const AVATAR_COLORS = ['#6366f1', '#8b5cf6', '#ec4899', '#f59e0b', '#0ea5e9'];

    for (let i = 0; i < roles.length; i++) {
      const { role, username, name, dept, cat } = roles[i];
      const pw = randomPassword(16);
      const hash = await bcrypt.hash(pw, 10);

      const { rows: [newUser] } = await client.query(
        `INSERT INTO marslab_schema.users
           (username, email, password, full_name, role, avatar_color, is_active, tenant_id, department_id, category_id)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE, $7, $8, $9)
         RETURNING id`,
        [
          `${username}_${demoSlug.slice(5)}`,
          `${username}.${demoSlug.slice(5)}@demo.rmt.local`,
          hash, name, role,
          AVATAR_COLORS[i],
          tenant.id, dept, cat,
        ]
      );

      // The Infra Manager sees every demo department (read-only)
      if (role === 'infra_manager') {
        for (const d of deptIds) {
          await client.query(
            `INSERT INTO marslab_schema.infra_manager_departments (tenant_id, user_id, department_id) VALUES ($1, $2, $3)`,
            [tenant.id, newUser.id, d]);
        }
      }

      // Seed curated dummy custom dashboard configuration for each demo account
      const tmpl = role === 'dept_admin'
        ? 'risk_guardian'
        : role === 'user'
        ? 'sales_closer'
        : role === 'infra_manager'
        ? 'minimalist_focus'
        : 'executive_velocity';

      const widgets = role === 'dept_admin'
        ? ['kpi_priority_pulse', 'table_overdue_contracts', 'table_pending_approvals', 'chart_status_breakdown', 'chart_monthly_trend']
        : role === 'user'
        ? ['kpi_pipeline_health', 'kpi_priority_pulse', 'table_action_queue', 'table_due_this_week', 'chart_status_breakdown']
        : role === 'infra_manager'
        ? ['kpi_priority_pulse', 'table_action_queue', 'chart_status_breakdown']
        : role === 'ceo'
        ? ['kpi_revenue_velocity', 'kpi_financial_margins', 'kpi_priority_pulse', 'chart_monthly_trend', 'chart_service_distribution', 'table_overdue_contracts']
        : ['kpi_revenue_velocity', 'kpi_priority_pulse', 'chart_monthly_trend', 'chart_service_distribution', 'table_action_queue'];

      const tmplName = tmpl === 'risk_guardian'
        ? 'Operations & Risk Guardian'
        : tmpl === 'sales_closer'
        ? 'Sales Quota & Pipeline Closer'
        : tmpl === 'minimalist_focus'
        ? 'Minimalist Focus Deck'
        : 'Executive Velocity';

      const dashboardSeed = {
        isEnabled: false,
        activeTemplate: tmpl,
        templateName: tmplName,
        themeAccent: role === 'dept_admin' ? 'amber' : role === 'user' ? 'indigo' : role === 'infra_manager' ? 'slate' : 'brand',
        density: role === 'dept_admin' || role === 'infra_manager' ? 'compact' : 'comfortable',
        widgets,
        customTitle: `${name}'s Custom Workspace`,
        quickFilters: { dateRange: 'all', status: 'all' },
      };

      await client.query(
        `INSERT INTO marslab_schema.user_dashboard_configs
           (user_id, tenant_id, is_enabled, active_template, layout_config, updated_at)
         VALUES ($1, $2, FALSE, $3, $4, CURRENT_TIMESTAMP)
         ON CONFLICT (user_id) DO UPDATE SET
           is_enabled = EXCLUDED.is_enabled,
           active_template = EXCLUDED.active_template,
           layout_config = EXCLUDED.layout_config,
           updated_at = CURRENT_TIMESTAMP`,
        [newUser.id, tenant.id, tmpl, JSON.stringify(dashboardSeed)]
      );

      credentials.push({ role, name, username: `${username}_${demoSlug.slice(5)}`, email: `${username}.${demoSlug.slice(5)}@demo.rmt.local`, password: pw });
    }

    // ── 6. Seed ~48 synthetic renewals covering every status / invoice / payment state ──
    let renewalSeq = 1;
    const PRODUCTS = ['Business Standard', 'Business Premium', 'Enterprise E3', 'Endpoint Protection', 'Email Gateway', 'Backup Pro', 'Collaboration Suite', 'CRM Professional'];
    const ENTITIES = ['MIPL', 'SIDCORPTECH', 'SPIOT'];
    const PLANS = ['yearly_plan', 'monthly_plan', 'quarterly_plan'];
    const FOLLOW_UPS = ['', 'Called client', 'Quote shared', 'Awaiting PO', 'Completed'];
    const demoRenewals = [];
    // [status, count, day range, confirmation]
    const BUCKETS = [
      ['Active',          18, [31, 180],  'pending'],
      ['Pending Renewal', 12, [1, 30],    'pending'],
      ['Pending Renewal',  4, [1, 15],    'renewed'],
      ['Expired',          8, [-90, -3],  'pending'],
      ['Expired',          4, [-120, -30], 'lost'],
      ['Active',           2, [0, 0],     'pending'],
    ];
    let n = 0;
    for (const [status, count, [lo, hi], confirmation] of BUCKETS) {
      for (let i = 0; i < count; i++, n++) {
        const value = randomBetween(4000, 150000);
        const invoiced = status === 'Expired' ? n % 3 !== 0 : n % 2 === 0;
        const paid = invoiced && (confirmation === 'renewed' || n % 3 === 0);
        demoRenewals.push({
          client: DEMO_CLIENTS[n % DEMO_CLIENTS.length],
          service: DEMO_SERVICES[n % DEMO_SERVICES.length],
          vendor: DEMO_VENDORS[n % DEMO_VENDORS.length],
          product: PRODUCTS[n % PRODUCTS.length],
          entity: ENTITIES[n % ENTITIES.length],
          plan: PLANS[n % PLANS.length],
          followUp: FOLLOW_UPS[n % FOLLOW_UPS.length],
          daysFromNow: randomBetween(lo, hi),
          value, status, confirmation, invoiced, paid,
          dept: deptIds[n % 2],
          cat: catIds[n % 4],
        });
      }
    }

    for (let i = 0; i < demoRenewals.length; i++) {
      const r = demoRenewals[i];
      const uniqueId = `DEMO-${String(renewalSeq++).padStart(4, '0')}`;
      const renewalDate = r.daysFromNow >= 0 ? futureDateDays(r.daysFromNow) : pastDateDays(-r.daysFromNow);
      const qty = randomBetween(1, 25);
      const purchaseCost = Math.round(r.value * 0.75 / qty);
      const salesCost = Math.round(r.value / qty);
      const slug = r.client.toLowerCase().replace(/[^a-z0-9]+/g, '');

      await client.query(
        `INSERT INTO marslab_schema.renewals
           (unique_id, client_name, service, renewal_date, value, owner, client_email, sales_email,
            contact_number, reference_id, status, renewal_confirmation, locked, created_by,
            quantity, purchase_cost, total_purchase_cost, sales_cost, total_sales_cost, profit,
            vendor, product, entity, plan_period, follow_up_status,
            invoice_status, invoice_number, invoice_value, payment_status, payment_amount,
            tenant_id, department_id, category_id,
            day_30_sent, day_20_sent, day_15_sent, day_10_sent, day_5_sent, day_3_sent, day_0_sent,
            sales_15_sent, sales_5_sent, sales_3_sent)
         VALUES ($1,$2,$3,$4,$5,'Demo User',$6,'demo_user@demo.rmt.local',
           $7,$8,$9,$10,1,
           (SELECT id FROM marslab_schema.users WHERE tenant_id=$11 AND role='user' LIMIT 1),
           $12,$13,$14,$15,$16,$17,
           $18,$19,$20,$21,$22,
           $23,$24,$25,$26,$27,
           $11,$28,$29,
           'No','No','No','No','No','No','No','No','No','No')`,
        [
          uniqueId, r.client, r.service, renewalDate, r.value,
          `accounts@${slug}.demo.rmt.local`,
          `+91 98${randomBetween(10000000, 99999999)}`, `PO-${randomBetween(10000, 99999)}`,
          r.status, r.confirmation, tenant.id,
          qty, purchaseCost, qty * purchaseCost, salesCost, qty * salesCost, qty * (salesCost - purchaseCost),
          r.vendor, r.product, r.entity, r.plan, r.followUp,
          r.invoiced ? 'Sent' : 'Not',
          r.invoiced ? `INV-${renewalSeq + 1000}` : null,
          r.invoiced ? r.value : null,
          r.paid ? 'Yes' : 'No',
          r.paid ? r.value : null,
          r.dept, r.cat,
        ]
      );
    }

    // ── 6b. Two years of history so the CEO's Quarter Review can compare quarters and years ──
    const OWNERS = ['Priya Nair', 'Rahul Verma', 'Meera Iyer', 'Arjun Mehta'];
    const LOSS_TEXT = ['Budget was cut this year', 'Moved to a competitor product', 'Service no longer needed', 'Client not responding after follow-ups', 'Consolidated onto another platform', ''];
    const RATE_BY_QUARTER_AGO = [0.86, 0.82, 0.78, 0.75, 0.72, 0.70, 0.73, 0.71];   // newest → oldest: improving recently
    for (let k = 0; k < 128; k++) {
      const daysAgo = 14 + Math.floor((k * 720) / 128);
      const qAgo = Math.min(7, Math.floor(daysAgo / 91));
      const roll = ((k * 37 + 11) % 100) / 100;
      const outcome = roll < RATE_BY_QUARTER_AGO[qAgo] ? 'renewed' : roll < RATE_BY_QUARTER_AGO[qAgo] + 0.14 ? 'lost' : 'overdue';
      const value = 15000 + ((k * 7919) % 140000);
      const sold = Math.round(value); const bought = Math.round(value * (outcome === 'renewed' ? 0.78 : 0.8));
      const invoiced = outcome === 'renewed';
      const paidFull = invoiced && (k % 7 !== 0);
      const renewalDate = pastDateDays(daysAgo);
      const invSent = pastDateDays(daysAgo + 5);
      const gap = 10 + ((k * 13) % 36);
      const uniqueId = `DEMO-${String(renewalSeq++).padStart(4, '0')}`;
      const clientName = DEMO_CLIENTS[k % DEMO_CLIENTS.length]; const slug = clientName.toLowerCase().replace(/[^a-z0-9]+/g, '');
      if (outcome === 'renewed') {
        // A renewed cycle lives in the permanent ledger (its contract row has moved on to the next cycle)
        await client.query(
          `INSERT INTO marslab_schema.renewal_outcomes
             (tenant_id, unique_id, client_name, service, vendor, owner, department_id, cycle_date, value, profit, total_sales_cost, invoice_value, payment_amount,
              invoice_sent_date, payment_received_date, outcome, source)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'renewed','demo')`,
          [tenant.id, uniqueId, clientName, DEMO_SERVICES[k % DEMO_SERVICES.length], DEMO_VENDORS[(k * 3) % DEMO_VENDORS.length], OWNERS[k % OWNERS.length], deptIds[k % 2],
            renewalDate, value, sold - bought, sold, value, paidFull ? value : Math.round(value * 0.5), invSent, paidFull ? pastDateDays(Math.max(0, daysAgo + 5 - gap)) : null]);
        continue;
      }
      await client.query(
        `INSERT INTO marslab_schema.renewals
           (unique_id, client_name, service, renewal_date, value, owner, client_email, sales_email, contact_number, reference_id,
            status, renewal_confirmation, locked, created_by, quantity, purchase_cost, total_purchase_cost, sales_cost, total_sales_cost, profit,
            vendor, product, entity, plan_period, follow_up_status, invoice_status, invoice_number, invoice_value, payment_status, payment_amount,
            invoice_sent_date, payment_received_date, expiry_reason, tenant_id, department_id, category_id,
            day_30_sent, day_20_sent, day_15_sent, day_10_sent, day_5_sent, day_3_sent, day_0_sent, sales_15_sent, sales_5_sent, sales_3_sent)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'demo_user@demo.rmt.local',$8,$9,$10,$11,1,
           (SELECT id FROM marslab_schema.users WHERE tenant_id=$12 AND role='user' LIMIT 1),
           1,$13,$13,$14,$14,$15,$16,$17,$18,'yearly_plan',$19,$20,$21,$22,$23,$24,$25,$26,$27,$12,$28,$29,
           'No','No','No','No','No','No','No','No','No','No')`,
        [uniqueId, clientName, DEMO_SERVICES[k % DEMO_SERVICES.length], renewalDate, value, OWNERS[k % OWNERS.length], `accounts@${slug}.demo.rmt.local`,
          `+91 98${randomBetween(10000000, 99999999)}`, `PO-${randomBetween(10000, 99999)}`,
          outcome === 'renewed' ? 'Active' : 'Expired', outcome === 'overdue' ? 'pending' : outcome,
          tenant.id, bought, sold, sold - bought, DEMO_VENDORS[(k * 3) % DEMO_VENDORS.length], PRODUCTS[k % PRODUCTS.length], ENTITIES[k % ENTITIES.length],
          outcome === 'renewed' ? 'Completed' : outcome === 'lost' ? 'Called client' : (k % 2 ? 'Quote shared' : ''),
          invoiced ? 'Sent' : 'Not', invoiced ? `INV-H${1000 + k}` : null, invoiced ? value : null, paidFull ? 'Yes' : 'No', invoiced ? (paidFull ? value : Math.round(value * 0.5)) : null,
          invoiced ? invSent : null, paidFull ? pastDateDays(Math.max(0, daysAgo + 5 - gap)) : null,
          outcome === 'lost' ? LOSS_TEXT[k % LOSS_TEXT.length] : null, deptIds[k % 2], catIds[k % 4]]);
    }

    // Client contact details (what the Infra Manager sees when opening a client)
    const CONTACTS = ['Anita Rao', 'Vikram Shah', 'Meera Iyer', 'Rohan Das', 'Priya Nair', 'Arjun Mehta', 'Kavya Reddy', 'Sanjay Kulkarni'];
    const STREETS = ['12 Residency Road, Bengaluru 560025', '48 Marine Drive, Mumbai 400020', '7 Anna Salai, Chennai 600002', '221 Park Street, Kolkata 700016', '5 Banjara Hills, Hyderabad 500034', '90 Connaught Place, New Delhi 110001'];
    const { rows: seeded } = await client.query(`SELECT id, client_name, client_email, contact_number, owner FROM marslab_schema.renewals WHERE tenant_id = $1`, [tenant.id]);
    const clientIdx = new Map();
    for (const r of seeded) {
      if (!clientIdx.has(r.client_name)) clientIdx.set(r.client_name, clientIdx.size);
      const k = clientIdx.get(r.client_name);
      await client.query(
        `UPDATE marslab_schema.renewals SET contact_person = $1, client_address = $2 WHERE id = $3`,
        [CONTACTS[k % CONTACTS.length], STREETS[k % STREETS.length], r.id]);
    }

    // ── 6c. Seed clients table and link all renewals to clients ───────────────
    for (const [cName, idx] of clientIdx.entries()) {
      const norm = cName.toLowerCase().trim();
      const slug = norm.replace(/[^a-z0-9]+/g, '');
      const email = `accounts@${slug}.demo.rmt.local`;
      const phone = `+91 98${randomBetween(10000000, 99999999)}`;
      const address = STREETS[idx % STREETS.length];
      const contact = CONTACTS[idx % CONTACTS.length];

      const { rows: [insertedClient] } = await client.query(
        `INSERT INTO marslab_schema.clients 
           (tenant_id, name, normalized_name, email, phone, address, account_owner, external_ids, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'Demo User', '{}'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
         ON CONFLICT (tenant_id, normalized_name) DO UPDATE SET updated_at = CURRENT_TIMESTAMP
         RETURNING id`,
        [tenant.id, cName, norm, email, phone, address]
      );

      if (insertedClient?.id) {
        await client.query(
          `UPDATE marslab_schema.renewals SET client_id = $1 WHERE tenant_id = $2 AND client_name = $3`,
          [insertedClient.id, tenant.id, cName]
        );
      }
    }

    // Activity log so the timeline / dashboard feeds aren't empty
    const { rows: demoUserRows } = await client.query(
      `SELECT id, full_name FROM marslab_schema.users WHERE tenant_id = $1`, [tenant.id]
    );
    const ACTIONS = [
      ['login', 'user', 'logged in.'],
      ['create', 'renewal', 'created a renewal.'],
      ['update', 'renewal', 'updated follow-up status.'],
      ['invoice', 'renewal', 'sent an invoice to the client.'],
      ['payment', 'renewal', 'recorded a payment.'],
    ];
    for (let i = 0; i < 25; i++) {
      const u = demoUserRows[i % demoUserRows.length];
      const [action, entity, text] = ACTIONS[i % ACTIONS.length];
      await client.query(
        `INSERT INTO marslab_schema.activity_logs (tenant_id, user_id, action, entity_type, details, created_at)
         VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP - ($6 || ' hours')::interval)`,
        [tenant.id, u.id, action, entity, `${u.full_name} ${text}`, String(i * 3)]
      );
    }

    // Keep the ID counter ahead of the seeded DEMO-#### ids so new renewals don't collide
    await client.query(
      `UPDATE marslab_schema.tenant_counters SET last_val = $2 WHERE tenant_id = $1 AND counter_type = 'renewal'`,
      [tenant.id, renewalSeq - 1]
    );

    // Update usage counter
    await client.query(
      `UPDATE marslab_schema.tenant_usage
       SET active_renewals = (SELECT COUNT(*) FROM marslab_schema.renewals WHERE tenant_id = $1), total_users = $2, total_departments = $3
       WHERE tenant_id = $1`,
      [tenant.id, roles.filter(r => r.role !== 'infra_manager').length, DEMO_DEPARTMENTS.length]
    );

    // ── 7. Record demo workspace ───────────────────────────────────────────
    const { rows: demoRows } = await client.query(
      `INSERT INTO platform.demo_workspaces
         (tenant_id, created_by, label, credentials)
       VALUES ($1, $2, $3, $4)
       RETURNING id, expires_at`,
      [tenant.id, admin?.id || null, label, JSON.stringify(credentials)]
    );

    await client.query('COMMIT');

    if (admin) {
      await logPlatformAudit(admin.id, admin.email, 'demo.created', {
        targetType: 'demo', targetId: demoRows[0].id,
        after: { slug: demoSlug, label },
        ip: ctx.ip, userAgent: ctx.userAgent,
      });
    }

    return {
      demo: {
        id: demoRows[0].id,
        tenantId: tenant.id,
        slug: tenant.slug,
        companyName: tenant.company_name,
        expiresAt: demoRows[0].expires_at,
        label,
      },
      credentials,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

const IS_DEMO_INSTANCE = process.env.DEMO_INSTANCE === 'true';
const DEMO_URL = (process.env.DEMO_URL || 'http://localhost:3002').replace(/\/$/, '');
const DEMO_KEY = process.env.DEMO_ADMIN_KEY || 'rmt_internal_demo_key_secret_2026';

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
let demoProcess = null;

async function tryStartDemoProcess() {
  if (IS_DEMO_INSTANCE) return false;
  try {
    const scriptPath = path.resolve(__dirname, '../../scripts/start-demo.mjs');
    console.log('[demo] Launching isolated demo server on port 3002:', scriptPath);
    demoProcess = spawn(process.execPath, [scriptPath], {
      detached: true,
      stdio: 'inherit',
      env: {
        ...process.env,
        DEMO_ADMIN_KEY: DEMO_KEY,
        ALLOW_DEV_CREDENTIALS: 'true',
      },
    });
    demoProcess.unref();

    // Poll until port 3002 responds (up to 8 seconds)
    for (let i = 0; i < 16; i++) {
      await new Promise(r => setTimeout(r, 500));
      try {
        const ping = await fetch(`${DEMO_URL}/api/auth/demo-accounts`, {
          signal: AbortSignal.timeout(1000)
        });
        if (ping.ok || ping.status === 404 || ping.status === 403) {
          console.log('[demo] Demo server on port 3002 is ready.');
          return true;
        }
      } catch {}
    }
  } catch (err) {
    console.error('[demo] Failed to auto-launch demo process:', err.message);
  }
  return false;
}

// ── Demo-environment proxy (production app) ──────────────────────────────────
// Sandboxes live in the separate demo instance (own port + database). The production app only
// reads/refreshes that environment over HTTP and never creates demo tenants itself.
async function demoEnvFetch(path, init = {}) {
  const doFetch = async () => {
    const r = await fetch(`${DEMO_URL}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', 'x-demo-key': DEMO_KEY, ...(init.headers || {}) },
      signal: AbortSignal.timeout(20000),
    });
    const data = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, data };
  };

  try {
    return await doFetch();
  } catch (err) {
    console.warn(`[demoEnvFetch] Initial fetch failed to ${DEMO_URL}${path}: ${err.message}. Attempting to launch demo instance...`);
    const started = await tryStartDemoProcess();
    if (started) {
      try {
        return await doFetch();
      } catch (retryErr) {
        console.error(`[demoEnvFetch] Retry after startup failed: ${retryErr.message}`);
      }
    }
    return {
      ok: false,
      status: 503,
      data: { error: 'Demo sandbox server is initializing. Please wait a moment and click Refresh again.' }
    };
  }
}

function envToRows(data) {
  if (!data?.accounts?.length) return [];
  return [{
    id: 'demo-environment',
    label: data.workspace,
    company_name: data.workspace,
    slug: DEMO_URL.replace(/^https?:\/\//, ''),
    url: DEMO_URL,
    created_at: data.createdAt || null,
    expires_at: data.expiresAt,
    is_active: true,
    credentials: data.accounts,
  }];
}

// ── POST /api/platform/demo/reset — demo instance only, called by the production app ──
router.post('/reset', async (req, res) => {
  const reqKey = req.headers['x-demo-key'] || req.query.key;
  const isAuthorized = reqKey === DEMO_KEY ||
    reqKey === 'rmt_internal_demo_key_secret_2026' ||
    process.env.NODE_ENV !== 'production' ||
    IS_DEMO_INSTANCE;

  if (!isAuthorized) {
    return res.status(403).json({ error: 'Not allowed.' });
  }
  try {
    await db.query(
      `UPDATE platform.demo_workspaces SET deleted_at = CURRENT_TIMESTAMP WHERE deleted_at IS NULL`
    );
    const { demo } = await createDemoWorkspace(req.body?.label || `Demo ${new Date().toISOString().slice(0, 10)}`);
    return res.json({ ok: true, workspace: demo.companyName, expiresAt: demo.expiresAt });
  } catch (err) {
    console.error('[demo/reset]', err);
    return res.status(500).json({ error: 'Failed to reset the demo environment.' });
  }
});

/** Ensures the demo instance always has one live sandbox. Called at startup and hourly. */
export async function ensureLiveDemoWorkspace() {
  const { rows } = await db.query(
    `SELECT 1 FROM platform.demo_workspaces dw
     JOIN marslab_schema.tenants t ON t.id = dw.tenant_id
     WHERE dw.deleted_at IS NULL AND dw.expires_at > CURRENT_TIMESTAMP + INTERVAL '1 hour' AND t.status <> 'cancelled'
     LIMIT 1`
  );
  if (rows.length === 0) {
    const { demo } = await createDemoWorkspace(`Demo ${new Date().toISOString().slice(0, 10)}`);
    console.log(`🧪 Demo environment provisioned: ${demo.companyName} (expires ${demo.expiresAt})`);
  }
}

router.use(authenticateMasterAdmin);

// ── POST /api/platform/demo/create ───────────────────────────────────────────
router.post('/create', async (req, res) => {
  try {
    const out = await createDemoWorkspace(req.body?.label, req.masterAdmin, { ip: req.ip, userAgent: req.headers['user-agent'] });
    return res.status(201).json({
      message: 'Demo workspace created.',
      ...out,
      warning: 'Demo workspaces cannot send emails and auto-delete after 24 hours.',
    });
  } catch (err) {
    console.error('[demo/create]', err);
    return res.status(500).json({ error: err.message || 'Failed to create demo workspace.' });
  }
});

// ── GET /api/platform/demo ────────────────────────────────────────────────────
router.get('/', async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT dw.id, dw.label, dw.created_at, dw.expires_at, dw.deleted_at, dw.credentials,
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
    const demoUrl = (process.env.FRONTEND_URL || 'http://localhost:3001').replace(/\/$/, '');
    return res.json(rows.map(r => ({
      ...r,
      url: `${demoUrl}/login/demo`,
      slug: `${demoUrl.replace(/^https?:\/\//, '')}/login/demo`
    })));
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
