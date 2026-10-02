/**
 * customers.js — M7 Customer Management Routes
 *
 * GET  /api/platform/customers            — paginated list with filters
 * GET  /api/platform/customers/:tenantId  — single tenant detail
 * POST /api/platform/customers/:tenantId/actions/:action — all audited mutations:
 *        change_plan | extend_trial | add_grace_days | suspend | reactivate |
 *        cancel | schedule_deletion | add_note | issue_licence | revoke_licence
 *
 * Security:
 *   - Master admin only (authenticateMasterAdmin)
 *   - NEVER reads tenant.renewals, tenant.users contacts, or any client data
 *   - All mutations write to platform.master_audit_logs
 */

import { Router } from 'express';
import crypto from 'crypto';
import db from '../db.js';
import { authenticateMasterAdmin } from './platformMiddleware.js';
import { logPlatformAudit } from './platformAuth.js';
import { transitionSubscription } from '../middleware/subscriptionGate.js';
import { invalidatePlanCache } from '../services/planService.js';

const router = Router();
router.use(authenticateMasterAdmin);

// ── GET /api/platform/customers ───────────────────────────────────────────────
router.get('/', async (req, res) => {
  const {
    status, plan, mode, expiring_soon, limit = 50, offset = 0, search,
  } = req.query;

  try {
    const params = [];
    const conditions = [];

    if (status) {
      params.push(status);
      conditions.push(`ts.status = $${params.length}`);
    }

    if (plan) {
      params.push(plan);
      conditions.push(`p.name = $${params.length}`);
    }

    if (mode) {
      params.push(mode);
      conditions.push(`t.deployment_mode = $${params.length}`);
    }

    if (expiring_soon === 'true') {
      conditions.push(`ts.status = 'trialing' AND ts.trial_ends_at <= CURRENT_TIMESTAMP + INTERVAL '2 days'`);
    }

    if (search) {
      params.push(`%${search.toLowerCase()}%`);
      conditions.push(`(LOWER(t.company_name) LIKE $${params.length} OR LOWER(t.slug) LIKE $${params.length})`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const { rows } = await db.query(
      `SELECT
         t.id, t.slug, t.company_name, t.legal_name, t.deployment_mode,
         t.timezone, t.country, t.status AS tenant_status, t.created_at,
         ts.id         AS sub_id,
         ts.status     AS sub_status,
         ts.billing_cycle,
         ts.trial_ends_at,
         ts.current_period_end,
         ts.grace_days,
         ts.auto_renew,
         p.name        AS plan_name,
         p.display_name AS plan_display_name,
         p.price_monthly,
         p.price_yearly,
         p.max_users,
         p.max_renewals,
         tu.active_renewals,
         tu.total_users,
         tu.total_departments,
         -- MRR contribution: monthly equivalent of current plan
         CASE
           WHEN ts.status = 'active' AND ts.billing_cycle = 'monthly' THEN p.price_monthly
           WHEN ts.status = 'active' AND ts.billing_cycle = 'yearly'  THEN p.price_yearly / 12
           ELSE 0
         END AS mrr_contribution,
         -- Trial days left
         CASE
           WHEN ts.trial_ends_at IS NOT NULL
           THEN GREATEST(0, EXTRACT(EPOCH FROM (ts.trial_ends_at - CURRENT_TIMESTAMP)) / 86400)::integer
         END AS trial_days_left
       FROM marslab_schema.tenants t
       LEFT JOIN platform.tenant_subscriptions ts ON ts.tenant_id = t.id
       LEFT JOIN platform.plans p ON p.id = ts.plan_id
       LEFT JOIN marslab_schema.tenant_usage tu ON tu.tenant_id = t.id
       ${where}
       ORDER BY t.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, parseInt(limit, 10), parseInt(offset, 10)]
    );

    const { rows: countRows } = await db.query(
      `SELECT COUNT(*) FROM marslab_schema.tenants t
       LEFT JOIN platform.tenant_subscriptions ts ON ts.tenant_id = t.id
       LEFT JOIN platform.plans p ON p.id = ts.plan_id
       ${where}`,
      params
    );

    return res.json({
      customers: rows,
      total: parseInt(countRows[0].count, 10),
      limit: parseInt(limit, 10),
      offset: parseInt(offset, 10),
    });
  } catch (err) {
    console.error('[platform/customers GET]', err);
    return res.status(500).json({ error: 'Failed to fetch customers.' });
  }
});

// ── GET /api/platform/customers/:tenantId ─────────────────────────────────────
router.get('/:tenantId', async (req, res) => {
  const { tenantId } = req.params;

  try {
    const { rows } = await db.query(
      `SELECT
         t.id, t.slug, t.company_name, t.legal_name, t.gstin,
         t.billing_address, t.state_code, t.country, t.timezone,
         t.fiscal_year_start_month, t.id_prefix, t.deployment_mode,
         t.status AS tenant_status, t.created_at,
         ts.status     AS sub_status,
         ts.billing_cycle, ts.trial_ends_at,
         ts.current_period_start, ts.current_period_end,
         ts.grace_days, ts.auto_renew,
         ts.provider, ts.provider_sub_id, ts.payment_network, ts.last_four,
         ts.cancelled_at, ts.pending_deletion_at,
         p.name AS plan_name, p.display_name, p.price_monthly, p.price_yearly,
         p.max_users, p.max_departments, p.max_renewals, p.features,
         tu.active_renewals, tu.total_users, tu.total_departments
       FROM marslab_schema.tenants t
       LEFT JOIN platform.tenant_subscriptions ts ON ts.tenant_id = t.id
       LEFT JOIN platform.plans p ON p.id = ts.plan_id
       LEFT JOIN marslab_schema.tenant_usage tu ON tu.tenant_id = t.id
       WHERE t.id = $1`,
      [tenantId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Tenant not found.' });
    }

    // Fetch subscription events
    const { rows: events } = await db.query(
      `SELECT event_type, new_status, actor_type, note, created_at
       FROM platform.subscription_events
       WHERE tenant_id = $1
       ORDER BY created_at DESC LIMIT 20`,
      [tenantId]
    );

    // Fetch internal notes
    const { rows: notes } = await db.query(
      `SELECT n.id, n.note, n.admin_email, n.created_at
       FROM platform.tenant_notes n
       WHERE n.tenant_id = $1
       ORDER BY n.created_at DESC LIMIT 20`,
      [tenantId]
    );

    return res.json({ ...rows[0], events, notes });
  } catch (err) {
    console.error('[platform/customers/:id GET]', err);
    return res.status(500).json({ error: 'Failed to fetch customer.' });
  }
});

// ── POST /api/platform/customers/:tenantId/actions/:action ────────────────────
router.post('/:tenantId/actions/:action', async (req, res) => {
  const { tenantId, action } = req.params;
  const body = req.body || {};

  try {
    // Verify tenant exists
    const { rows: tenantCheck } = await db.query(
      `SELECT id, slug, company_name FROM marslab_schema.tenants WHERE id = $1`,
      [tenantId]
    );
    if (tenantCheck.length === 0) {
      return res.status(404).json({ error: 'Tenant not found.' });
    }
    const tenant = tenantCheck[0];

    const auditNote = body.note || null;
    let result = {};

    switch (action) {
      // ── Change plan ──────────────────────────────────────────────────────
      case 'change_plan': {
        const { plan_name, billing_cycle } = body;
        if (!plan_name) return res.status(400).json({ error: 'plan_name is required.' });

        const { rows: planRows } = await db.query(
          `SELECT id, name FROM platform.plans WHERE name = $1`,
          [plan_name]
        );
        if (planRows.length === 0) {
          return res.status(400).json({ error: `Plan "${plan_name}" not found.` });
        }

        const { rows: prevRows } = await db.query(
          `SELECT p.name AS plan_name, ts.billing_cycle FROM platform.tenant_subscriptions ts
           JOIN platform.plans p ON p.id = ts.plan_id WHERE ts.tenant_id = $1`,
          [tenantId]
        );

        await db.query(
          `UPDATE platform.tenant_subscriptions
           SET plan_id = $2, billing_cycle = COALESCE($3, billing_cycle),
               status = 'active', updated_at = CURRENT_TIMESTAMP
           WHERE tenant_id = $1`,
          [tenantId, planRows[0].id, billing_cycle || null]
        );

        invalidatePlanCache(tenantId);

        await logPlatformAudit(req.masterAdmin.id, req.masterAdmin.email, 'subscription.plan_changed', {
          targetType: 'tenant', targetId: tenantId,
          before: prevRows[0] || {},
          after: { plan_name, billing_cycle },
          note: auditNote, ip: req.ip, userAgent: req.headers['user-agent'],
        });

        result = { message: `Plan changed to "${plan_name}".` };
        break;
      }

      // ── Extend trial ─────────────────────────────────────────────────────
      case 'extend_trial': {
        const days = parseInt(body.days || 7, 10);
        if (days < 1 || days > 90) {
          return res.status(400).json({ error: 'days must be between 1 and 90.' });
        }

        await db.query(
          `UPDATE platform.tenant_subscriptions
           SET trial_ends_at = COALESCE(trial_ends_at, CURRENT_TIMESTAMP) + ($2 || ' days')::INTERVAL,
               status = CASE WHEN status = 'trial_expired' THEN 'trialing' ELSE status END,
               updated_at = CURRENT_TIMESTAMP
           WHERE tenant_id = $1`,
          [tenantId, days]
        );

        invalidatePlanCache(tenantId);

        await logPlatformAudit(req.masterAdmin.id, req.masterAdmin.email, 'subscription.trial_extended', {
          targetType: 'tenant', targetId: tenantId,
          after: { extended_days: days },
          note: auditNote, ip: req.ip, userAgent: req.headers['user-agent'],
        });

        result = { message: `Trial extended by ${days} day(s).` };
        break;
      }

      // ── Add grace days ────────────────────────────────────────────────────
      case 'add_grace_days': {
        const graceDays = parseInt(body.grace_days || 3, 10);
        await db.query(
          `UPDATE platform.tenant_subscriptions
           SET grace_days = COALESCE(grace_days, 0) + $2, updated_at = CURRENT_TIMESTAMP
           WHERE tenant_id = $1`,
          [tenantId, graceDays]
        );

        invalidatePlanCache(tenantId);

        await logPlatformAudit(req.masterAdmin.id, req.masterAdmin.email, 'subscription.grace_days_added', {
          targetType: 'tenant', targetId: tenantId,
          after: { grace_days: graceDays },
          note: auditNote, ip: req.ip, userAgent: req.headers['user-agent'],
        });

        result = { message: `${graceDays} grace day(s) added.` };
        break;
      }

      // ── Suspend ───────────────────────────────────────────────────────────
      case 'suspend': {
        await transitionSubscription(tenantId, 'suspended', {
          actorId: req.masterAdmin.id,
          actorType: 'master_admin',
          note: auditNote || 'Suspended by master admin',
        });

        await logPlatformAudit(req.masterAdmin.id, req.masterAdmin.email, 'tenant.suspended', {
          targetType: 'tenant', targetId: tenantId,
          note: auditNote, ip: req.ip, userAgent: req.headers['user-agent'],
        });

        result = { message: `Tenant "${tenant.company_name}" suspended.` };
        break;
      }

      // ── Reactivate ────────────────────────────────────────────────────────
      case 'reactivate': {
        await transitionSubscription(tenantId, 'active', {
          actorId: req.masterAdmin.id,
          actorType: 'master_admin',
          note: auditNote || 'Reactivated by master admin',
        });

        await logPlatformAudit(req.masterAdmin.id, req.masterAdmin.email, 'tenant.reactivated', {
          targetType: 'tenant', targetId: tenantId,
          note: auditNote, ip: req.ip, userAgent: req.headers['user-agent'],
        });

        result = { message: `Tenant "${tenant.company_name}" reactivated.` };
        break;
      }

      // ── Cancel ────────────────────────────────────────────────────────────
      case 'cancel': {
        await transitionSubscription(tenantId, 'cancelled', {
          actorId: req.masterAdmin.id,
          actorType: 'master_admin',
          note: auditNote || 'Cancelled by master admin',
        });

        await db.query(
          `UPDATE platform.tenant_subscriptions SET cancelled_at = CURRENT_TIMESTAMP WHERE tenant_id = $1`,
          [tenantId]
        );

        await logPlatformAudit(req.masterAdmin.id, req.masterAdmin.email, 'tenant.cancelled', {
          targetType: 'tenant', targetId: tenantId,
          note: auditNote, ip: req.ip, userAgent: req.headers['user-agent'],
        });

        result = { message: `Tenant "${tenant.company_name}" subscription cancelled.` };
        break;
      }

      // ── Schedule deletion ─────────────────────────────────────────────────
      case 'schedule_deletion': {
        await transitionSubscription(tenantId, 'pending_deletion', {
          actorId: req.masterAdmin.id,
          actorType: 'master_admin',
          note: auditNote || 'Scheduled for deletion by master admin',
        });

        await db.query(
          `UPDATE platform.tenant_subscriptions
           SET pending_deletion_at = CURRENT_TIMESTAMP
           WHERE tenant_id = $1`,
          [tenantId]
        );

        await logPlatformAudit(req.masterAdmin.id, req.masterAdmin.email, 'tenant.deletion_scheduled', {
          targetType: 'tenant', targetId: tenantId,
          note: auditNote, ip: req.ip, userAgent: req.headers['user-agent'],
        });

        result = { message: `Tenant "${tenant.company_name}" scheduled for deletion (30-day window).` };
        break;
      }

      // ── Add internal note ─────────────────────────────────────────────────
      case 'add_note': {
        if (!body.note || !body.note.trim()) {
          return res.status(400).json({ error: 'Note text is required.' });
        }

        const { rows: noteRows } = await db.query(
          `INSERT INTO platform.tenant_notes (tenant_id, admin_id, admin_email, note)
           VALUES ($1, $2, $3, $4)
           RETURNING id, note, created_at`,
          [tenantId, req.masterAdmin.id, req.masterAdmin.email, body.note.trim()]
        );

        result = { message: 'Note added.', note: noteRows[0] };
        break;
      }

      // ── Issue deployment licence ──────────────────────────────────────────
      case 'issue_licence': {
        const licenceKey = `RMT-LIC-${crypto.randomBytes(24).toString('hex').toUpperCase()}`;
        const expiresAt = body.expires_at ? new Date(body.expires_at) : null;

        const { rows: licRows } = await db.query(
          `INSERT INTO platform.deployment_licences
             (tenant_id, licence_key, expires_at, max_seats, issued_by, notes)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id, licence_key, expires_at`,
          [tenantId, licenceKey, expiresAt, body.max_seats || null, req.masterAdmin.id, body.note || null]
        );

        await logPlatformAudit(req.masterAdmin.id, req.masterAdmin.email, 'licence.issued', {
          targetType: 'tenant', targetId: tenantId,
          after: { licence_id: licRows[0].id },
          note: auditNote, ip: req.ip, userAgent: req.headers['user-agent'],
        });

        result = { message: 'Licence issued.', licence: licRows[0] };
        break;
      }

      // ── Revoke deployment licence ─────────────────────────────────────────
      case 'revoke_licence': {
        if (!body.licence_id) {
          return res.status(400).json({ error: 'licence_id is required.' });
        }

        await db.query(
          `UPDATE platform.deployment_licences
           SET revoked = TRUE, revoked_at = CURRENT_TIMESTAMP, revoked_by = $3
           WHERE id = $1 AND tenant_id = $2`,
          [body.licence_id, tenantId, req.masterAdmin.id]
        );

        await logPlatformAudit(req.masterAdmin.id, req.masterAdmin.email, 'licence.revoked', {
          targetType: 'tenant', targetId: tenantId,
          after: { licence_id: body.licence_id },
          note: auditNote, ip: req.ip, userAgent: req.headers['user-agent'],
        });

        result = { message: 'Licence revoked.' };
        break;
      }

      default:
        return res.status(400).json({ error: `Unknown action: "${action}".` });
    }

    return res.json(result);
  } catch (err) {
    console.error(`[platform/customers/${req.params.tenantId}/actions/${action}]`, err);
    return res.status(500).json({ error: `Action "${action}" failed.` });
  }
});

export default router;
