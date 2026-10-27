import { Router } from 'express';
import db from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { canViewCostAndMargin } from '../auth/permissions.js';
import { processRenewals } from '../services/scheduler.js';
import { buildScopeClause, notificationRoleBuckets } from '../utils/scope.js';
import {
  getUserDashboardConfig,
  saveUserDashboardConfig,
  generateAiDashboardSuggestion,
  getFilteredWidgetsForUser,
  STANDARD_TEMPLATES,
} from '../services/customDashboardService.js';

const router = Router();

// Optional ?startDate=&endDate= (YYYY-MM-DD) query params — drives the
// dashboard's quarter/date-range filter (all 10 stat boxes + the action
// queue). Appended after the scope clause's own params, so callers pass
// scopeParams.length as nextParamIndex. Both endpoints below already filter
// their underlying rows on renewal_date in various ways, so this ANDs a
// renewal_date bound onto whatever scope + status logic each query already
// has, rather than replacing it.
function buildDateRangeClause(req, nextParamIndex) {
  const { startDate, endDate } = req.query;
  if (!startDate || !endDate) return { clause: '', params: [] };
  return {
    clause: ` AND renewal_date BETWEEN $${nextParamIndex} AND $${nextParamIndex + 1}`,
    params: [startDate, endDate],
  };
}

// Dashboard KPIs
router.get('/stats', authenticateToken, async (req, res) => {
  try {
    const scope = buildScopeClause(req.user, 1);
    const dateRange = buildDateRangeClause(req, scope.params.length + 1);
    const p = [...scope.params, ...dateRange.params];
    const clause = scope.clause + dateRange.clause;

    const totalReq = db.query(`SELECT COUNT(*) as count FROM renewals WHERE is_deleted = false ${clause}`, p);
    const activeReq = db.query(`SELECT COUNT(*) as count FROM renewals WHERE status = 'Active' AND is_deleted = false ${clause}`, p);
    const pendingReq = db.query(`SELECT COUNT(*) as count FROM renewals WHERE status = 'Pending Renewal' AND is_deleted = false ${clause}`, p);
    const renewedReq = db.query(`SELECT COUNT(*) as count FROM renewals WHERE (status = 'Renewed' OR renewal_confirmation = 'renewed') AND is_deleted = false ${clause}`, p);
    const expiredReq = db.query(`SELECT COUNT(*) as count FROM renewals WHERE status = 'Expired' AND is_deleted = false ${clause}`, p);
    const revenueReq = db.query(`SELECT COALESCE(SUM(value), 0) as total FROM renewals WHERE is_deleted = false ${clause}`, p);
    const profitReq = db.query(`SELECT COALESCE(SUM(profit), 0) as total FROM renewals WHERE status != 'Expired' AND is_deleted = false ${clause}`, p);
    const lossReq = db.query(`SELECT COALESCE(SUM(profit), 0) as total FROM renewals WHERE status = 'Expired' AND is_deleted = false ${clause}`, p);

    // Phase 2 Actionable Metrics
    const dueTodayReq = db.query(`SELECT COUNT(*) as count FROM renewals WHERE renewal_date = CURRENT_DATE AND is_deleted = false AND status IN ('Active','Pending Renewal') AND (renewal_confirmation IS NULL OR renewal_confirmation != 'renewed') ${clause}`, p);
    const dueThisWeekReq = db.query(`SELECT COUNT(*) as count FROM renewals WHERE renewal_date >= CURRENT_DATE AND renewal_date <= (CURRENT_DATE + INTERVAL '7 days')::date AND is_deleted = false AND status IN ('Active','Pending Renewal') AND (renewal_confirmation IS NULL OR renewal_confirmation != 'renewed') ${clause}`, p);
    const dueThisMonthReq = db.query(`SELECT COUNT(*) as count FROM renewals WHERE to_char(renewal_date, 'YYYY-MM') = to_char(CURRENT_DATE, 'YYYY-MM') AND is_deleted = false AND status IN ('Active','Pending Renewal') AND (renewal_confirmation IS NULL OR renewal_confirmation != 'renewed') ${clause}`, p);
    const overdueReq = db.query(`SELECT COUNT(*) as count FROM renewals WHERE (renewal_date < CURRENT_DATE OR status = 'Expired') AND is_deleted = false AND status != 'Renewed' AND (renewal_confirmation IS NULL OR renewal_confirmation != 'renewed') ${clause}`, p);
    const pendingClientApprovalReq = db.query(`SELECT COUNT(*) as count FROM renewals WHERE (renewal_confirmation = 'pending' OR status = 'Pending Renewal') AND is_deleted = false ${clause}`, p);
    const quotesSentReq = db.query(`SELECT COUNT(*) as count FROM renewals WHERE (invoice_status = 'Sent' OR (invoice_number IS NOT NULL AND invoice_number != '')) AND is_deleted = false ${clause}`, p);
    const revenueThisMonthReq = db.query(`SELECT COALESCE(SUM(value), 0) as total FROM renewals WHERE (status = 'Renewed' OR renewal_confirmation = 'renewed') AND (to_char(updated_at, 'YYYY-MM') = to_char(CURRENT_DATE, 'YYYY-MM') OR to_char(renewal_date, 'YYYY-MM') = to_char(CURRENT_DATE, 'YYYY-MM')) AND is_deleted = false ${clause}`, p);
    const expectedRevenueReq = db.query(`SELECT COALESCE(SUM(value), 0) as total FROM renewals WHERE status IN ('Active','Pending Renewal') AND (renewal_confirmation IS NULL OR renewal_confirmation != 'renewed') AND is_deleted = false ${clause}`, p);
    const pendingFollowupsReq = db.query(`SELECT COUNT(*) as count FROM renewals WHERE follow_up_status != 'Completed' AND status IN ('Active','Pending Renewal') AND (renewal_confirmation IS NULL OR renewal_confirmation != 'renewed') AND is_deleted = false ${clause}`, p);

    const today = new Date().toISOString().split('T')[0];
    const d30 = new Date(); d30.setDate(d30.getDate() + 30);
    const d30str = d30.toISOString().split('T')[0];
    const upcomingScope = buildScopeClause(req.user, 3);
    const upcomingReq = db.query(`SELECT COUNT(*) as count FROM renewals WHERE renewal_date BETWEEN $1 AND $2 AND status != 'Renewed' AND is_deleted = false ${upcomingScope.clause}`, [today, d30str, ...upcomingScope.params]);

    const [
      totalRes, activeRes, pendingRes, renewedRes, expiredRes, revenueRes, profitRes, lossRes,
      dueTodayRes, dueThisWeekRes, dueThisMonthRes, overdueRes, pendingApprovalRes, quotesSentRes,
      revenueThisMonthRes, expectedRevenueRes, pendingFollowupsRes, upcomingRes
    ] = await Promise.all([
      totalReq, activeReq, pendingReq, renewedReq, expiredReq, revenueReq, profitReq, lossReq,
      dueTodayReq, dueThisWeekReq, dueThisMonthReq, overdueReq, pendingClientApprovalReq, quotesSentReq,
      revenueThisMonthReq, expectedRevenueReq, pendingFollowupsReq, upcomingReq
    ]);

    const renewedCount = parseInt(renewedRes.rows[0].count);
    const expiredCount = parseInt(expiredRes.rows[0].count);
    const totalFinished = renewedCount + expiredCount;
    const conversionRate = totalFinished > 0 ? parseFloat(((renewedCount / totalFinished) * 100).toFixed(1)) : 0;

    res.json({
      total: parseInt(totalRes.rows[0].count),
      active: parseInt(activeRes.rows[0].count),
      pending: parseInt(pendingRes.rows[0].count),
      renewed: renewedCount,
      expired: expiredCount,
      revenue: parseFloat(revenueRes.rows[0].total),
      profit: canViewCostAndMargin(req.user, req.tenant) ? parseFloat(profitRes.rows[0].total) : null,
      loss: canViewCostAndMargin(req.user, req.tenant) ? parseFloat(lossRes.rows[0].total) : null,
      upcoming: parseInt(upcomingRes.rows[0].count),

      // Phase 2 Actionable Metrics
      dueToday: parseInt(dueTodayRes.rows[0].count),
      dueThisWeek: parseInt(dueThisWeekRes.rows[0].count),
      dueThisMonth: parseInt(dueThisMonthRes.rows[0].count),
      overdue: parseInt(overdueRes.rows[0].count),
      pendingClientApproval: parseInt(pendingApprovalRes.rows[0].count),
      quotesSent: parseInt(quotesSentRes.rows[0].count),
      revenueThisMonth: parseFloat(revenueThisMonthRes.rows[0].total),
      expectedRevenue: parseFloat(expectedRevenueRes.rows[0].total),
      conversionRate: conversionRate,
      pendingFollowups: parseInt(pendingFollowupsRes.rows[0].count)
    });
  } catch (err) {
    console.error('Stats error:', err);
    res.status(500).json({ error: 'Failed to fetch stats.' });
  }
});

// Department-level split (super_admin only — the one place cross-department
// aggregation is allowed, since dept_admin/user must never see other
// departments' numbers even in aggregate).
router.get('/stats/by-department', authenticateToken, requireRole('super_admin'), async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT d.id as department_id, d.name as department_name,
        COUNT(r.id)::int as total,
        COALESCE(SUM(r.value), 0)::float as revenue,
        COALESCE(SUM(r.profit), 0)::float as profit
      FROM departments d
      LEFT JOIN renewals r ON r.department_id = d.id AND r.is_deleted = false
      WHERE d.is_active = true
      GROUP BY d.id, d.name
      ORDER BY d.name ASC
    `);
    res.json(rows);
  } catch (err) {
    console.error('Department stats error:', err);
    res.status(500).json({ error: 'Failed to fetch department stats.' });
  }
});

// Actionable items requiring priority attention
router.get('/actionable-items', authenticateToken, async (req, res) => {
  try {
    const { limit = 10 } = req.query;
    const scope = buildScopeClause(req.user, 2, 'r');
    const { rows } = await db.query(`
      SELECT r.id, r.unique_id, r.client_name, r.service, r.renewal_date, r.value, r.status, r.follow_up_status, r.invoice_status, r.renewal_confirmation, r.owner
      FROM renewals r
      WHERE r.is_deleted = false
        AND (
          r.renewal_date <= (CURRENT_DATE + INTERVAL '7 days')::date
          OR r.status = 'Expired'
          OR r.follow_up_status != 'Completed'
          OR r.renewal_confirmation = 'pending'
        )
        AND (r.renewal_confirmation IS NULL OR r.renewal_confirmation != 'renewed')
        ${scope.clause}
      ORDER BY
        CASE
          WHEN r.renewal_date = CURRENT_DATE THEN 1
          WHEN r.renewal_date < CURRENT_DATE THEN 2
          WHEN r.renewal_date <= (CURRENT_DATE + INTERVAL '7 days')::date THEN 3
          ELSE 4
        END,
        r.renewal_date ASC
      LIMIT $1
    `, [parseInt(limit), ...scope.params]);
    res.json(rows);
  } catch (err) {
    console.error('Actionable items error:', err);
    res.status(500).json({ error: 'Failed to fetch actionable items.' });
  }
});

// Activity logs (Admin only) — dept_admin only sees activity from their own department's users
router.get('/activity-logs', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  try {
    const { limit = 50 } = req.query;
    const params = [parseInt(limit)];
    let deptClause = '';
    if (req.user.role === 'dept_admin') {
      deptClause = ' WHERE u.department_id = $2';
      params.push(req.user.departmentId);
    }
    const { rows } = await db.query(`
      SELECT al.*, u.full_name, u.role, u.email, u.avatar_color, u.department_id, d.name as department_name
      FROM activity_logs al
      LEFT JOIN users u ON al.user_id = u.id
      LEFT JOIN departments d ON u.department_id = d.id
      ${deptClause}
      ORDER BY al.created_at DESC LIMIT $1
    `, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch activity logs.' });
  }
});

// Email logs (Admin only)
router.get('/email-logs', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  try {
    const { limit = 1000, month, date, search } = req.query;
    let query = `
      SELECT
        el.id,
        el.renewal_id,
        el.recipient_email,
        el.recipient_type,
        el.email_type,
        el.subject,
        el.status,
        el.error_message,
        el.sent_at,
        el.message_body,
        COALESCE(el.client_name, r.client_name, 'System / Automation') AS client_name,
        COALESCE(el.service, r.service, '') AS service,
        r.unique_id
      FROM email_logs el
      LEFT JOIN renewals r ON el.renewal_id = r.id
      WHERE 1=1
    `;
    const params = [];

    if (req.user.role === 'dept_admin') {
      params.push(req.user.departmentId);
      query += ` AND r.department_id = $${params.length}`;
    }

    if (month) {
      params.push(month);
      query += ` AND to_char(el.sent_at, 'YYYY-MM') = $${params.length}`;
    }

    if (date) {
      params.push(date);
      query += ` AND to_char(el.sent_at, 'YYYY-MM-DD') = $${params.length}`;
    }

    if (search && search.trim() !== '') {
      params.push(`%${search.trim()}%`);
      const searchIdx = params.length;
      query += ` AND (COALESCE(el.client_name, r.client_name) ILIKE $${searchIdx} OR el.recipient_email ILIKE $${searchIdx} OR el.subject ILIKE $${searchIdx} OR el.email_type ILIKE $${searchIdx})`;
    }

    query += ` ORDER BY el.sent_at DESC`;

    if (limit !== 'all') {
      params.push(parseInt(limit) || 1000);
      query += ` LIMIT $${params.length}`;
    }

    const { rows } = await db.query(query, params);
    res.json(rows);
  } catch (err) {
    console.error('Email logs fetch error:', err);
    res.status(500).json({ error: 'Failed to fetch email logs.' });
  }
});

// Client email history & complete client dossier
router.get('/client-email-history', authenticateToken, async (req, res) => {
  try {
    const clientName = String(req.query.client_name || '').trim();
    if (!clientName) {
      return res.status(400).json({ error: 'client_name query parameter is required.' });
    }

    const tenantId = req.user.tenantId;

    // 1. Fetch all email logs matching client_name or matching renewals for this client
    const { rows: emails } = await db.query(`
      SELECT
        el.id,
        el.renewal_id,
        el.recipient_email,
        el.recipient_type,
        el.email_type,
        el.subject,
        el.status,
        el.error_message,
        el.sent_at,
        el.message_body,
        COALESCE(el.client_name, r.client_name, 'Client') AS client_name,
        COALESCE(el.service, r.service, '') AS service,
        r.unique_id
      FROM email_logs el
      LEFT JOIN renewals r ON el.renewal_id = r.id
      WHERE (el.tenant_id = $1 OR el.tenant_id IS NULL)
        AND (
          COALESCE(el.client_name, '') ILIKE $2
          OR COALESCE(r.client_name, '') ILIKE $2
          OR (el.renewal_id IS NOT NULL AND el.renewal_id IN (
            SELECT id FROM renewals WHERE (tenant_id = $1 OR tenant_id IS NULL) AND client_name ILIKE $2
          ))
        )
      ORDER BY el.sent_at DESC
    `, [tenantId, `%${clientName}%`]);

    // 2. Fetch all renewals / contracts associated with this client
    const { rows: renewals } = await db.query(`
      SELECT
        r.id,
        r.unique_id,
        r.client_name,
        r.client_email,
        r.sales_email,
        r.contact_number,
        r.service,
        r.product,
        r.vendor,
        r.value,
        r.renewal_date,
        r.status,
        r.owner,
        r.quotation_number,
        r.invoice_number,
        r.payment_status,
        r.payment_amount,
        r.plan_period,
        r.plan_duration,
        r.renewal_confirmation,
        r.stop_email,
        (r.renewal_date - CURRENT_DATE) AS days_left
      FROM renewals r
      WHERE (r.tenant_id = $1 OR r.tenant_id IS NULL)
        AND r.client_name ILIKE $2
        AND r.is_deleted = false
      ORDER BY r.renewal_date ASC
    `, [tenantId, `%${clientName}%`]);

    // Summary statistics
    const totalEmails = emails.length;
    const sentCount = emails.filter(e => e.status === 'sent').length;
    const failedCount = emails.filter(e => e.status === 'failed').length;

    // Contact info aggregation
    const primaryClient = renewals[0] || {};
    const recipientEmails = Array.from(new Set(emails.map(e => e.recipient_email).concat(renewals.map(r => r.client_email)).filter(Boolean)));

    res.json({
      client_name: primaryClient.client_name || clientName,
      total_emails: totalEmails,
      sent_count: sentCount,
      failed_count: failedCount,
      recipient_emails: recipientEmails,
      emails,
      renewals,
      client_details: {
        client_name: primaryClient.client_name || clientName,
        client_email: primaryClient.client_email || emails[0]?.recipient_email || '',
        sales_email: primaryClient.sales_email || '',
        contact_number: primaryClient.contact_number || '',
        owner: primaryClient.owner || '',
        status: primaryClient.status || (renewals.length > 0 ? renewals[0].status : 'Active'),
        total_contract_value: renewals.reduce((sum, r) => sum + (parseFloat(r.value) || 0), 0),
        active_services_count: renewals.length,
      }
    });
  } catch (err) {
    console.error('Error fetching client email history:', err);
    res.status(500).json({ error: 'Failed to fetch client email history.' });
  }
});

// Notification Center Actionable Categories
router.get('/notification-center', authenticateToken, async (req, res) => {
  try {
    const scope = buildScopeClause(req.user, 1);
    const dateRange = buildDateRangeClause(req, scope.params.length + 1);
    const p = [...scope.params, ...dateRange.params];
    const clause = scope.clause + dateRange.clause;

    const dueTodayReq = db.query(`
      SELECT id, unique_id, client_name, service, renewal_date, value, status, 'due_today' as category
      FROM renewals
      WHERE is_deleted = false AND renewal_date = CURRENT_DATE AND (renewal_confirmation IS NULL OR renewal_confirmation != 'renewed') ${clause}
      ORDER BY value DESC
    `, p);

    const overdueReq = db.query(`
      SELECT id, unique_id, client_name, service, renewal_date, value, status, 'overdue' as category
      FROM renewals
      WHERE is_deleted = false AND (renewal_date < CURRENT_DATE OR status = 'Expired') AND (renewal_confirmation IS NULL OR renewal_confirmation != 'renewed') ${clause}
      ORDER BY renewal_date ASC
    `, p);

    const clientResponseReq = db.query(`
      SELECT id, unique_id, client_name, service, renewal_date, value, status, renewal_confirmation, 'client_response' as category
      FROM renewals
      WHERE is_deleted = false AND renewal_confirmation IN ('awaiting_client_approval', 'reminder_sent', 'quote_sent') ${clause}
      ORDER BY updated_at DESC
    `, p);

    const quotePendingReq = db.query(`
      SELECT id, unique_id, client_name, service, renewal_date, value, status, 'quote_pending' as category
      FROM renewals
      WHERE is_deleted = false AND renewal_confirmation IN ('quote_sent', 'awaiting_client_approval') ${clause}
      ORDER BY renewal_date ASC
    `, p);

    const paymentPendingReq = db.query(`
      SELECT id, unique_id, client_name, service, renewal_date, value, status, 'payment_pending' as category
      FROM renewals
      WHERE is_deleted = false AND invoice_status = 'Sent' AND (payment_status = 'No' OR payment_status IS NULL) ${clause}
      ORDER BY value DESC
    `, p);

    const [dueToday, overdue, clientResponse, quotePending, paymentPending] = await Promise.all([
      dueTodayReq, overdueReq, clientResponseReq, quotePendingReq, paymentPendingReq
    ]);

    res.json({
      categories: {
        dueToday: dueToday.rows.length,
        overdue: overdue.rows.length,
        clientResponse: clientResponse.rows.length,
        quotePending: quotePending.rows.length,
        paymentPending: paymentPending.rows.length
      },
      items: {
        dueToday: dueToday.rows,
        overdue: overdue.rows,
        clientResponse: clientResponse.rows,
        quotePending: quotePending.rows,
        paymentPending: paymentPending.rows
      }
    });
  } catch (err) {
    console.error('Notification center fetch error:', err);
    res.status(500).json({ error: 'Failed to fetch notification center data.' });
  }
});

// Notifications
router.get('/notifications', authenticateToken, async (req, res) => {
  try {
    const buckets = notificationRoleBuckets(req.user.role);
    const { rows: notifications } = await db.query(`
      SELECT * FROM notifications
      WHERE (user_id = $1 OR role = ANY($2) OR role IS NULL)
      ORDER BY created_at DESC LIMIT 50
    `, [req.user.id, buckets]);

    const { rows } = await db.query(`
      SELECT COUNT(*) as count FROM notifications
      WHERE (user_id = $1 OR role = ANY($2) OR role IS NULL) AND read = 0
    `, [req.user.id, buckets]);

    res.json({ notifications, unread: parseInt(rows[0].count) });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch notifications.' });
  }
});

// Mark notification read (only the owning user or matching role or system-wide notification can mark it)
router.put('/notifications/:id/read', authenticateToken, async (req, res) => {
  try {
    const buckets = notificationRoleBuckets(req.user.role);
    await db.query(
      'UPDATE notifications SET read = 1 WHERE id = $1 AND (user_id = $2 OR role = ANY($3) OR role IS NULL OR user_id IS NULL)',
      [req.params.id, req.user.id, buckets]
    );
    await db.query("UPDATE notification_log SET read_at = COALESCE(read_at, NOW()) WHERE notification_id = $1 AND user_id = $2", [req.params.id, req.user.id]).catch(() => {});
    res.json({ success: true });
  } catch(err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Mark all read
router.put('/notifications/read-all', authenticateToken, async (req, res) => {
  try {
    const buckets = notificationRoleBuckets(req.user.role);
    await db.query('UPDATE notifications SET read = 1 WHERE (user_id = $1 OR role = ANY($2) OR role IS NULL OR user_id IS NULL)', [req.user.id, buckets]);
    await db.query("UPDATE notification_log SET read_at = COALESCE(read_at, NOW()) WHERE user_id = $1 AND channel = 'inapp'", [req.user.id]).catch(() => {});
    res.json({ success: true });
  } catch(err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Trigger scheduler manually (admin only)
router.post('/trigger-scheduler', authenticateToken, requireRole('super_admin', 'dept_admin'), (req, res) => {
  processRenewals();
  res.json({ message: 'Scheduler triggered.' });
});

// Status distribution for charts
router.get('/charts/status', authenticateToken, async (req, res) => {
  try {
    const scope = buildScopeClause(req.user, 1);
    const { rows } = await db.query(`SELECT status, COUNT(*) as count FROM renewals WHERE is_deleted = false ${scope.clause} GROUP BY status`, scope.params);
    // Ensure count is parsed if pg returns strings for bigints
    res.json(rows.map(r => ({ status: r.status, count: parseInt(r.count) })));
  } catch (err) {
    res.status(500).json({ error: 'Failed.' });
  }
});

// Services & Sub-Products distribution for nested pie charts
router.get('/charts/services', authenticateToken, async (req, res) => {
  try {
    const scope = buildScopeClause(req.user, 1);
    const { rows } = await db.query(`
      SELECT service, COUNT(*)::int as count, COALESCE(SUM(value), 0)::float as revenue
      FROM renewals
      WHERE is_deleted = false AND service IS NOT NULL AND service != '' ${scope.clause}
      GROUP BY service
      ORDER BY count DESC
    `, scope.params);

    const rScope = buildScopeClause(req.user, 1, 'r');
    const { rows: allRecords } = await db.query(`
      SELECT 
        r.id, r.unique_id, r.service, r.client_name, r.value, r.status, 
        r.renewal_date AS expiry_date, r.renewal_date, r.vendor, r.purchase_cost, 
        r.profit, r.owner, r.client_email, r.sales_email, r.contact_number, 
        r.invoice_number, r.quotation_number, r.reference_id, r.plan_period, 
        r.payment_status, r.edit_status, r.expiry_reason,
        r.department_id, COALESCE(d.name, 'General Operations') AS department_name
      FROM renewals r
      LEFT JOIN departments d ON r.department_id = d.id
      WHERE r.is_deleted = false AND r.service IS NOT NULL AND r.service != '' ${rScope.clause}
      ORDER BY r.renewal_date ASC
    `, rScope.params);

    res.json({
      summary: rows,
      allRecords: allRecords
    });
  } catch (err) {
    console.error('Service chart error:', err);
    res.status(500).json({ error: 'Failed to fetch service chart data.' });
  }
});

// Monthly renewals for charts (Past & Current Actual Client Data)
router.get('/charts/monthly', authenticateToken, async (req, res) => {
  try {
    const scope = buildScopeClause(req.user, 1);
    const { rows } = await db.query(`
      SELECT
        to_char(renewal_date, 'YYYY-MM') as month,
        COUNT(*)::int as count,
        COALESCE(SUM(value), 0)::float as revenue,
        COALESCE(SUM(profit), 0)::float as profit,
        -- How much of this month's revenue actually carries a recorded profit
        -- figure. The UI needs this to say whether a margin is trustworthy
        -- rather than silently averaging over rows that have no profit set.
        COALESCE(SUM(CASE WHEN profit IS NOT NULL THEN value ELSE 0 END), 0)::float as revenue_with_profit
      FROM renewals
      WHERE is_deleted = false
        AND renewal_date IS NOT NULL
        AND renewal_date <= (CURRENT_DATE + INTERVAL '12 months')::date
        ${scope.clause}
      GROUP BY month
      ORDER BY month ASC
      LIMIT 16
    `, scope.params);
    res.json(rows.map(r => ({
      month: r.month,
      count: parseInt(r.count),
      revenue: parseFloat(r.revenue),
      profit: parseFloat(r.profit),
      revenueWithProfit: parseFloat(r.revenue_with_profit)
    })));
  } catch (err) {
    console.error('Monthly chart fetch error:', err);
    res.status(500).json({ error: 'Failed to fetch monthly chart data.' });
  }
});

// ── CUSTOM DASHBOARD & INTELLIGENCE LAYER (Strict RBAC Scoped) ───────────────
// Get current user custom dashboard config, templates & allowed widgets
router.get('/custom-config', authenticateToken, async (req, res) => {
  try {
    const config = await getUserDashboardConfig(req.user, req.tenant);
    const availableWidgets = getFilteredWidgetsForUser(req.user, req.tenant);
    res.json({
      config,
      availableWidgets,
      standardTemplates: STANDARD_TEMPLATES,
    });
  } catch (err) {
    console.error('Custom dashboard config fetch error:', err);
    res.status(500).json({ error: 'Failed to fetch custom dashboard configuration.' });
  }
});

// Save or update user custom dashboard config
router.post('/custom-config', authenticateToken, async (req, res) => {
  try {
    const result = await saveUserDashboardConfig(req.user, req.tenant, req.body || {});
    res.json(result);
  } catch (err) {
    console.error('Custom dashboard config save error:', err);
    res.status(500).json({ error: 'Failed to save custom dashboard configuration.' });
  }
});

// Intelligence Layer: generate suggested custom dashboard from natural language English prompt
router.post('/ai-suggest', authenticateToken, async (req, res) => {
  try {
    const { prompt } = req.body || {};
    if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
      return res.status(400).json({ error: 'Please provide a description of the dashboard you would like to build.' });
    }
    const suggestion = generateAiDashboardSuggestion({
      prompt: prompt.trim(),
      user: req.user,
      tenant: req.tenant,
    });
    res.json(suggestion);
  } catch (err) {
    console.error('AI dashboard suggest error:', err);
    res.status(500).json({ error: 'Failed to generate AI dashboard suggestion.' });
  }
});

// Reset user custom dashboard to system default
router.delete('/custom-config', authenticateToken, async (req, res) => {
  try {
    await db.query(
      `DELETE FROM marslab_schema.user_dashboard_configs WHERE user_id = $1`,
      [req.user.id]
    );
    const defaultConfig = await getUserDashboardConfig(req.user, req.tenant);
    res.json({
      success: true,
      message: 'Dashboard reset to default role layout.',
      config: defaultConfig,
    });
  } catch (err) {
    console.error('Custom dashboard reset error:', err);
    res.status(500).json({ error: 'Failed to reset custom dashboard.' });
  }
});

export default router;
