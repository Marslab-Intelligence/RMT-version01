/**
 * planRequests.js — Master Console Plan Change Requests Management
 *
 * Implements the Master Console workflow for tenant plan upgrade & downgrade requests:
 *   GET  /api/platform/plan-requests           — list all requests with usage, plan, and tenant data
 *   POST /api/platform/plan-requests/:id/approve — master admin approves; schedules plan change for when current plan completes
 *   POST /api/platform/plan-requests/:id/reject  — master admin rejects with reason
 *   POST /api/platform/plan-requests/:id/apply-now — optional instant activation without waiting for cycle completion
 */

import { Router } from 'express';
import db from '../db.js';
import { authenticateMasterAdmin } from './platformMiddleware.js';
import { logPlatformAudit } from './platformAuth.js';
import { invalidatePlanCache } from '../services/planService.js';
import { applyScheduledPlanChanges } from '../services/scheduler.js';

const router = Router();
router.use(authenticateMasterAdmin);

// ── GET /api/platform/plan-requests ──────────────────────────────────────────
router.get('/', async (req, res) => {
  const { status, search } = req.query;

  try {
    const params = [];
    const conditions = [];

    if (status && status !== 'all') {
      params.push(status);
      conditions.push(`r.status = $${params.length}`);
    }

    if (search) {
      params.push(`%${search.toLowerCase()}%`);
      conditions.push(`(LOWER(t.company_name) LIKE $${params.length} OR LOWER(t.slug) LIKE $${params.length})`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const { rows: requests } = await db.query(
      `SELECT
         r.id,
         r.tenant_id,
         r.requested_by_user_id,
         r.requested_by_name,
         r.requested_by_email,
         r.request_type,
         r.billing_cycle,
         r.status,
         r.reason,
         r.effective_date,
         r.reviewed_at,
         r.review_notes,
         r.created_at,
         r.updated_at,
         -- Tenant Details
         t.company_name,
         t.slug,
         t.deployment_mode,
         -- Current Plan Details
         cp.id AS current_plan_id,
         cp.name AS current_plan_name,
         cp.display_name AS current_plan_display_name,
         cp.price_monthly AS current_price_monthly,
         cp.price_yearly AS current_price_yearly,
         -- Target Plan Details
         tp.id AS target_plan_id,
         tp.name AS target_plan_name,
         tp.display_name AS target_plan_display_name,
         tp.price_monthly AS target_price_monthly,
         tp.price_yearly AS target_price_yearly,
         tp.max_users AS target_max_users,
         tp.max_departments AS target_max_departments,
         tp.max_renewals AS target_max_renewals,
         tp.features AS target_features,
         -- Current Live Usage
         COALESCE(tu.active_renewals, 0) AS active_renewals,
         COALESCE(tu.total_users, 0) AS total_users,
         COALESCE(tu.total_departments, 0) AS total_departments,
         -- Subscription Details
         ts.status AS sub_status,
         ts.current_period_start,
         ts.current_period_end,
         ts.scheduled_plan_id,
         -- Reviewer Details
         ma.full_name AS reviewer_name,
         ma.email AS reviewer_email
       FROM platform.plan_change_requests r
       JOIN marslab_schema.tenants t ON t.id = r.tenant_id
       JOIN platform.plans cp ON cp.id = r.current_plan_id
       JOIN platform.plans tp ON tp.id = r.target_plan_id
       LEFT JOIN marslab_schema.tenant_usage tu ON tu.tenant_id = r.tenant_id
       LEFT JOIN platform.tenant_subscriptions ts ON ts.tenant_id = r.tenant_id
       LEFT JOIN platform.master_admins ma ON ma.id = r.reviewed_by
       ${where}
       ORDER BY
         CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END,
         r.created_at DESC`,
      params
    );

    // Count pending concerns
    const { rows: countRows } = await db.query(
      `SELECT COUNT(*)::int AS pending_count
       FROM platform.plan_change_requests
       WHERE status = 'pending'`
    );

    return res.json({
      requests,
      pendingCount: countRows[0]?.pending_count || 0,
    });
  } catch (err) {
    console.error('[GET /platform/plan-requests]', err);
    return res.status(500).json({ error: 'Failed to fetch plan change requests.' });
  }
});

// ── POST /api/platform/plan-requests/:id/approve ─────────────────────────────
router.post('/:id/approve', async (req, res) => {
  const { id } = req.params;
  const adminId = req.masterAdmin?.id;
  const adminEmail = req.masterAdmin?.email;

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const { rows: reqRows } = await client.query(
      `SELECT r.*, t.company_name, t.slug,
              tp.name AS target_plan_name, tp.display_name AS target_plan_display_name
       FROM platform.plan_change_requests r
       JOIN marslab_schema.tenants t ON t.id = r.tenant_id
       JOIN platform.plans tp ON tp.id = r.target_plan_id
       WHERE r.id = $1`,
      [id]
    );

    if (reqRows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Plan change request not found.' });
    }

    const request = reqRows[0];
    if (request.status !== 'pending') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: `Request cannot be approved; current status is '${request.status}'.` });
    }

    // Fetch tenant subscription
    const { rows: subRows } = await client.query(
      `SELECT * FROM platform.tenant_subscriptions WHERE tenant_id = $1`,
      [request.tenant_id]
    );

    if (subRows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Tenant subscription not found.' });
    }

    const sub = subRows[0];
    // Plan change takes effect after current plan completes (current_period_end)
    const effectiveDate = sub.current_period_end || new Date(Date.now() + 30 * 86400000);

    // 1. Update request status to 'approved'
    await client.query(
      `UPDATE platform.plan_change_requests
       SET status = 'approved',
           effective_date = $2,
           reviewed_by = $3,
           reviewed_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [id, effectiveDate, adminId]
    );

    // 2. Schedule the plan switch in tenant_subscriptions
    await client.query(
      `UPDATE platform.tenant_subscriptions
       SET scheduled_plan_id = $2,
           scheduled_billing_cycle = $3,
           downgrade_effective_at = $4,
           active_request_id = $5,
           updated_at = CURRENT_TIMESTAMP
       WHERE tenant_id = $1`,
      [request.tenant_id, request.target_plan_id, request.billing_cycle, effectiveDate, id]
    );

    // 3. Record audit logs & events
    await client.query(
      `INSERT INTO platform.master_audit_logs
         (admin_id, admin_email, action, target_type, target_id, before_data, after_data, note)
       VALUES ($1, $2, 'plan_request.approved', 'plan_change_request', $3, $4, $5, $6)`,
      [
        adminId,
        adminEmail,
        id,
        JSON.stringify({ status: 'pending' }),
        JSON.stringify({ status: 'approved', target_plan: request.target_plan_name, effective_date: effectiveDate }),
        `Approved ${request.request_type} to ${request.target_plan_display_name} for ${request.company_name}. Scheduled for ${effectiveDate.toISOString().split('T')[0]}`
      ]
    );

    await client.query(
      `INSERT INTO platform.subscription_events (
         tenant_id, sub_id, event_type, old_status, new_status, actor_id, actor_type, note, payload
       ) VALUES ($1, $2, 'plan_change_approved', $3, $3, $4, 'master_admin', $5, $6)`,
      [
        request.tenant_id,
        sub.id,
        sub.status,
        adminId,
        `Master Admin approved plan ${request.request_type} to ${request.target_plan_display_name}. Scheduled to start after current plan completes on ${effectiveDate.toISOString().split('T')[0]}.`,
        JSON.stringify({ targetPlan: request.target_plan_name, effectiveDate, requestId: id })
      ]
    );

    await client.query('COMMIT');
    invalidatePlanCache(request.tenant_id);

    return res.json({
      success: true,
      message: `Plan ${request.request_type} approved! The new plan (${request.target_plan_display_name}) is scheduled to start on ${effectiveDate.toISOString().split('T')[0]} after the current plan completes.`,
      effectiveDate,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[POST /platform/plan-requests/:id/approve]', err);
    return res.status(500).json({ error: 'Failed to approve plan change request.' });
  } finally {
    client.release();
  }
});

// ── POST /api/platform/plan-requests/:id/reject ──────────────────────────────
router.post('/:id/reject', async (req, res) => {
  const { id } = req.params;
  const { reason = 'Declined by platform administrator.' } = req.body;
  const adminId = req.masterAdmin?.id;
  const adminEmail = req.masterAdmin?.email;

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const { rows: reqRows } = await client.query(
      `SELECT r.*, t.company_name, tp.display_name AS target_plan_display_name
       FROM platform.plan_change_requests r
       JOIN marslab_schema.tenants t ON t.id = r.tenant_id
       JOIN platform.plans tp ON tp.id = r.target_plan_id
       WHERE r.id = $1`,
      [id]
    );

    if (reqRows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Plan change request not found.' });
    }

    const request = reqRows[0];
    if (request.status !== 'pending') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: `Request cannot be rejected; current status is '${request.status}'.` });
    }

    // 1. Update request status to 'rejected'
    await client.query(
      `UPDATE platform.plan_change_requests
       SET status = 'rejected',
           review_notes = $2,
           reviewed_by = $3,
           reviewed_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [id, reason, adminId]
    );

    // 2. Clear any active request / scheduled plan link on subscription
    await client.query(
      `UPDATE platform.tenant_subscriptions
       SET active_request_id = NULL,
           scheduled_plan_id = CASE WHEN scheduled_plan_id = $2 THEN NULL ELSE scheduled_plan_id END,
           scheduled_billing_cycle = CASE WHEN scheduled_plan_id = $2 THEN NULL ELSE scheduled_billing_cycle END,
           downgrade_effective_at = CASE WHEN scheduled_plan_id = $2 THEN NULL ELSE downgrade_effective_at END,
           updated_at = CURRENT_TIMESTAMP
       WHERE tenant_id = $1`,
      [request.tenant_id, request.target_plan_id]
    );

    // 3. Record audit logs
    await client.query(
      `INSERT INTO platform.master_audit_logs
         (admin_id, admin_email, action, target_type, target_id, before_data, after_data, note)
       VALUES ($1, $2, 'plan_request.rejected', 'plan_change_request', $3, $4, $5, $6)`,
      [
        adminId,
        adminEmail,
        id,
        JSON.stringify({ status: 'pending' }),
        JSON.stringify({ status: 'rejected', reason }),
        `Rejected ${request.request_type} request for ${request.company_name}: ${reason}`
      ]
    );

    await client.query('COMMIT');
    invalidatePlanCache(request.tenant_id);

    return res.json({
      success: true,
      message: 'Plan change request rejected.',
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[POST /platform/plan-requests/:id/reject]', err);
    return res.status(500).json({ error: 'Failed to reject plan change request.' });
  } finally {
    client.release();
  }
});

// ── POST /api/platform/plan-requests/:id/apply-now ───────────────────────────
// Allows Master Admin to immediately activate the approved plan without waiting for current cycle end
router.post('/:id/apply-now', async (req, res) => {
  const { id } = req.params;
  const adminId = req.masterAdmin?.id;

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const { rows: reqRows } = await client.query(
      `SELECT r.*, t.company_name, t.slug,
              tp.name AS target_plan_name, tp.display_name AS target_plan_display_name
       FROM platform.plan_change_requests r
       JOIN marslab_schema.tenants t ON t.id = r.tenant_id
       JOIN platform.plans tp ON tp.id = r.target_plan_id
       WHERE r.id = $1`,
      [id]
    );

    if (reqRows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Plan change request not found.' });
    }

    const request = reqRows[0];
    const newCycle = request.billing_cycle || 'monthly';
    const start = new Date();
    const end = new Date(start.getTime() + (newCycle === 'yearly' ? 365 : 30) * 86400000);

    // Transition subscription to target plan immediately
    await client.query(
      `UPDATE platform.tenant_subscriptions
       SET plan_id = $2,
           billing_cycle = $3,
           status = 'active',
           current_period_start = $4,
           current_period_end = $5,
           scheduled_plan_id = NULL,
           scheduled_billing_cycle = NULL,
           downgrade_effective_at = NULL,
           active_request_id = NULL,
           updated_at = CURRENT_TIMESTAMP
       WHERE tenant_id = $1`,
      [request.tenant_id, request.target_plan_id, newCycle, start, end]
    );

    // Mark request as applied
    await client.query(
      `UPDATE platform.plan_change_requests
       SET status = 'applied',
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [id]
    );

    // Record audit event
    await client.query(
      `INSERT INTO platform.subscription_events (
         tenant_id, event_type, old_status, new_status, actor_id, actor_type, note, payload
       ) VALUES ($1, 'plan_changed', 'active', 'active', $2, 'master_admin', $3, $4)`,
      [
        request.tenant_id,
        adminId,
        `Master Admin activated ${request.target_plan_display_name} plan immediately.`,
        JSON.stringify({ targetPlan: request.target_plan_name, newCycle, start, end })
      ]
    );

    await client.query('COMMIT');
    invalidatePlanCache(request.tenant_id);

    return res.json({
      success: true,
      message: `Plan ${request.target_plan_display_name} activated immediately for ${request.company_name}!`,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[POST /platform/plan-requests/:id/apply-now]', err);
    return res.status(500).json({ error: 'Failed to immediately apply plan.' });
  } finally {
    client.release();
  }
});

export default router;
