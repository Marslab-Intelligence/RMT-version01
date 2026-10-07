import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import db from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { computeUserPerformance } from '../utils/userMetrics.js';
import { assertWithinPlan, incrementUsage, loadTenantPlan } from '../services/planService.js';

const AVATAR_COLORS = ['#6366f1', '#8b5cf6', '#ec4899', '#f59e0b', '#10b981', '#3b82f6', '#ef4444', '#14b8a6'];

const router = Router();

function slugify(name) {
  return String(name).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

// A dept_admin or user may only ever access their own department; super_admin is
// unrestricted. Used by /services and department routes.
function assertDeptAccess(req, res, departmentId) {
  if (isNaN(departmentId)) {
    res.status(400).json({ error: 'Valid department ID is required.' });
    return false;
  }
  if (req.user.role === 'super_admin') return true;
  if ((req.user.role === 'dept_admin' || req.user.role === 'user') && req.user.departmentId === departmentId) return true;
  res.status(403).json({ error: 'You do not have access to this department.' });
  return false;
}

// GET /api/departments — super_admin sees all, dept_admin and user see only their own.
router.get('/', authenticateToken, requireRole('super_admin', 'dept_admin', 'user'), async (req, res) => {
  try {
    const params = [];
    let whereClause = '';
    if (req.user.role === 'dept_admin' || req.user.role === 'user') {
      params.push(req.user.departmentId);
      whereClause = 'WHERE d.id = $1';
    }
    // Rollup KPIs per department (Analytics: revenue/profit/overdue/
    // conversion) — same "overdue" and "conversion rate" definitions used
    // on the main dashboard (server/routes/dashboard.js /stats), computed
    // here scoped to department_id via a correlated subquery so the count
    // of departments returned stays small (a handful, not hundreds) and
    // this doesn't need the CTE treatment computeUserPerformance uses.
    const { rows } = await db.query(`
      SELECT d.id, d.name, d.slug, d.is_active, d.created_at,
        (SELECT COUNT(*) FROM categories c WHERE c.department_id = d.id AND c.is_active = TRUE) as service_count,
        (SELECT COUNT(*) FROM users u WHERE u.department_id = d.id) as user_count,
        (SELECT COALESCE(SUM(r.value), 0) FROM renewals r WHERE r.department_id = d.id AND r.is_deleted = false) as revenue,
        (SELECT COALESCE(SUM(r.profit), 0) FROM renewals r WHERE r.department_id = d.id AND r.is_deleted = false) as profit,
        (SELECT COUNT(*) FROM renewals r WHERE r.department_id = d.id AND r.is_deleted = false AND r.status IN ('Active', 'Pending Renewal')) as active_count,
        (SELECT COUNT(*) FROM renewals r WHERE r.department_id = d.id AND r.is_deleted = false
           AND (r.renewal_date < CURRENT_DATE OR r.status = 'Expired') AND r.status != 'Renewed'
           AND (r.renewal_confirmation IS NULL OR r.renewal_confirmation != 'renewed')) as overdue_count,
        (SELECT COUNT(*) FROM renewals r WHERE r.department_id = d.id AND r.is_deleted = false
           AND (r.status = 'Renewed' OR r.renewal_confirmation = 'renewed')) as renewed_count,
        (SELECT COUNT(*) FROM renewals r WHERE r.department_id = d.id AND r.is_deleted = false AND r.status = 'Expired') as expired_count
      FROM departments d
      ${whereClause}
      ORDER BY d.name ASC
    `, params);

    res.json(rows.map((d) => {
      const renewedCount = parseInt(d.renewed_count, 10);
      const expiredCount = parseInt(d.expired_count, 10);
      const finished = renewedCount + expiredCount;
      const revenue = parseFloat(d.revenue);
      const profit = parseFloat(d.profit);
      return {
        id: d.id,
        name: d.name,
        slug: d.slug,
        is_active: d.is_active,
        created_at: d.created_at,
        service_count: d.service_count,
        user_count: d.user_count,
        revenue,
        profit,
        marginPct: revenue > 0 ? Math.round((profit / revenue) * 1000) / 10 : 0,
        activeCount: parseInt(d.active_count, 10),
        overdueCount: parseInt(d.overdue_count, 10),
        conversionRatePct: finished > 0 ? Math.round((renewedCount / finished) * 1000) / 10 : 0,
      };
    }));
  } catch (err) {
    console.error('[Departments GET]', err);
    res.status(500).json({ error: 'Failed to fetch departments.' });
  }
});

// GET /api/departments/plan-quota — retrieve plan department & seat limits and current usage
router.get('/plan-quota', authenticateToken, async (req, res) => {
  try {
    const tenantId = req.user?.tenantId || req.tenant?.id;
    const planInfo = await loadTenantPlan(tenantId);

    // Live counts
    const [deptRes, userRes] = await Promise.all([
      db.query('SELECT COUNT(*)::int as count FROM departments WHERE is_active = true'),
      db.query('SELECT COUNT(*)::int as count FROM users WHERE is_active = true')
    ]);

    const usedDepartments = deptRes.rows[0]?.count ?? (planInfo.total_departments || 0);
    const usedUsers = userRes.rows[0]?.count ?? (planInfo.total_users || 0);

    const maxDepartments = planInfo.max_departments;
    const maxUsers = planInfo.max_users;

    const isUnlimitedDepartments = maxDepartments === -1 || maxDepartments >= 999999;
    const isUnlimitedUsers = maxUsers === -1 || maxUsers >= 999999;

    const remainingDepartments = isUnlimitedDepartments ? 999999 : Math.max(0, maxDepartments - usedDepartments);
    const remainingUsers = isUnlimitedUsers ? 999999 : Math.max(0, maxUsers - usedUsers);

    res.json({
      plan: {
        id: planInfo.plan_id,
        name: planInfo.plan_name,
        displayName: planInfo.display_name,
        maxDepartments,
        maxUsers,
        maxRenewals: planInfo.max_renewals,
        features: planInfo.features || {}
      },
      usage: {
        departments: usedDepartments,
        users: usedUsers,
        renewals: planInfo.active_renewals || 0
      },
      remaining: {
        departments: remainingDepartments,
        users: remainingUsers
      },
      canAddDepartment: isUnlimitedDepartments || usedDepartments < maxDepartments,
      canAddUser: isUnlimitedUsers || usedUsers < maxUsers,
      isUnlimitedDepartments,
      isUnlimitedUsers,
      servicesLimit: 'unlimited'
    });
  } catch (err) {
    console.error('[Departments plan-quota GET]', err);
    res.status(500).json({ error: 'Failed to fetch department and seat plan quotas.' });
  }
});

// POST /api/departments — super_admin only.
// Department admin is MANDATORY, user(s) inside department is OPTIONAL.
// Enforces plan limits for both departments and user seats.
router.post('/', authenticateToken, requireRole('super_admin'), async (req, res) => {
  const { name, admin, users = [], allow_no_admin } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'Department name is required.' });
  }
  const slug = slugify(name);
  if (!slug) {
    return res.status(400).json({ error: 'Department name must contain at least one alphanumeric character.' });
  }

  // Admin validation: Admin is mandatory unless explicitly bypassed (e.g. initial setup)
  const hasAdmin = admin && (admin.existingUserId || (admin.full_name?.trim() && admin.email?.trim()));
  if (!hasAdmin && !allow_no_admin) {
    return res.status(400).json({ error: 'Department Admin is mandatory. Please provide a department administrator.' });
  }

  const client = await db.connect();
  try {
    const tenantId = req.user?.tenantId || req.tenant?.id;
    await client.query('BEGIN');

    // 1. Check Department limit
    try {
      await assertWithinPlan(client, tenantId, 'department', 1);
    } catch (planErr) {
      if (planErr.code === 'PLAN_LIMIT') {
        await client.query('ROLLBACK');
        client.release();
        return res.status(402).json({
          code: 'PLAN_LIMIT',
          resource: 'department',
          limit: planErr.limit,
          used: planErr.used,
          message: `You have reached the department limit of ${planErr.limit} for your current plan. Please upgrade to create more departments.`,
          upgradeUrl: '/billing',
        });
      }
      throw planErr;
    }

    // 2. Check User Seat limits (only if admin or users are being added):
    const isNewAdmin = Boolean(hasAdmin && !admin.existingUserId);
    const optionalUsers = Array.isArray(users) ? users.filter(u => u && u.email && u.full_name) : [];
    const newSeatsNeeded = (isNewAdmin ? 1 : 0) + optionalUsers.length;

    if (newSeatsNeeded > 0) {
      try {
        await assertWithinPlan(client, tenantId, 'user', newSeatsNeeded);
      } catch (planErr) {
        if (planErr.code === 'PLAN_LIMIT') {
          await client.query('ROLLBACK');
          client.release();
          return res.status(402).json({
            code: 'PLAN_LIMIT',
            resource: 'user',
            limit: planErr.limit,
            used: planErr.used,
            message: `Adding this department and members requires ${newSeatsNeeded} seat(s), but your plan limit is ${planErr.limit} (${planErr.used} currently used). Please upgrade to add more seats.`,
            upgradeUrl: '/billing',
          });
        }
        throw planErr;
      }
    }

    // Helper to generate username
    const generateUsername = async (email) => {
      let base = email.toLowerCase().split('@')[0].replace(/[^a-z0-9]/g, '_');
      if (!base) base = 'user';
      let un = base;
      let cnt = 1;
      while (true) {
        const { rows: chk } = await client.query('SELECT id FROM users WHERE username = $1', [un]);
        if (chk.length === 0) break;
        un = `${base}_${cnt++}`;
      }
      return un;
    };

    // 3. Insert Department
    const { rows: deptRows } = await client.query(
      `INSERT INTO departments (name, slug, created_by, tenant_id) VALUES ($1, $2, $3, $4) RETURNING id, name, slug, is_active, created_at`,
      [name.trim(), slug, req.user.id, tenantId]
    );
    const department = deptRows[0];

    // 4. Handle Optional Department Admin
    let assignedAdmin = null;
    if (hasAdmin) {
      if (admin.existingUserId) {
        const existingId = parseInt(admin.existingUserId, 10);
        const { rows: updAdmin } = await client.query(
          `UPDATE users SET role = 'dept_admin', department_id = $1, is_active = true WHERE id = $2 RETURNING id, full_name, email, role, avatar_color`,
          [department.id, existingId]
        );
        if (updAdmin.length === 0) {
          await client.query('ROLLBACK');
          client.release();
          return res.status(404).json({ error: 'Selected admin user was not found.' });
        }
        assignedAdmin = updAdmin[0];
      } else {
        const normalizedEmail = admin.email.toLowerCase().trim();
        const { rows: chkEmail } = await client.query('SELECT id FROM users WHERE LOWER(email) = $1', [normalizedEmail]);
        if (chkEmail.length > 0) {
          await client.query('ROLLBACK');
          client.release();
          return res.status(409).json({ error: `A user with email "${normalizedEmail}" already exists. Select them from existing members or use another email.` });
        }

        const un = await generateUsername(normalizedEmail);
        const pwd = admin.password && admin.password.trim() ? admin.password.trim() : crypto.randomBytes(16).toString('hex');
        const pwdHash = await bcrypt.hash(pwd, 10);
        const avatarColor = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];

        const { rows: newAdminRows } = await client.query(
          `INSERT INTO users (username, email, password, full_name, role, department_id, avatar_color, is_active, tenant_id)
           VALUES ($1, $2, $3, $4, 'dept_admin', $5, $6, true, $7)
           RETURNING id, full_name, email, role, avatar_color`,
          [un, normalizedEmail, pwdHash, admin.full_name.trim(), department.id, avatarColor, tenantId]
        );
        assignedAdmin = newAdminRows[0];
      }
    }

    // 5. Handle Optional Users inside the department
    const createdUsers = [];
    for (const u of optionalUsers) {
      const normalizedEmail = u.email.toLowerCase().trim();
      const { rows: chkEmail } = await client.query('SELECT id FROM users WHERE LOWER(email) = $1', [normalizedEmail]);
      if (chkEmail.length > 0) {
        continue; // Skip if already exists or handle gracefully
      }
      const un = await generateUsername(normalizedEmail);
      const pwd = u.password && u.password.trim() ? u.password.trim() : crypto.randomBytes(16).toString('hex');
      const pwdHash = await bcrypt.hash(pwd, 10);
      const avatarColor = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];

      const { rows: insertedUser } = await client.query(
        `INSERT INTO users (username, email, password, full_name, role, department_id, avatar_color, is_active, tenant_id)
         VALUES ($1, $2, $3, $4, 'user', $5, $6, true, $7)
         RETURNING id, full_name, email, role, avatar_color`,
        [un, normalizedEmail, pwdHash, u.full_name.trim(), department.id, avatarColor, tenantId]
      );
      createdUsers.push(insertedUser[0]);
    }

    await client.query('COMMIT');
    client.release();

    // Increment usage
    incrementUsage(tenantId, 'department', 1).catch(e => console.error('[incrementUsage dept]', e));
    if (newSeatsNeeded > 0) {
      incrementUsage(tenantId, 'user', newSeatsNeeded).catch(e => console.error('[incrementUsage user]', e));
    }

    await db.query(
      `INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details, tenant_id) VALUES ($1, 'create', 'department', $2, $3, $4)`,
      [req.user.id, String(department.id), `Created department: ${department.name}${assignedAdmin ? ` with admin ${assignedAdmin.full_name}` : ''}`, tenantId]
    );

    res.status(201).json({
      ...department,
      admin: assignedAdmin,
      users: createdUsers
    });
  } catch (err) {
    await client.query('ROLLBACK');
    client.release();
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A department with this name already exists.' });
    }
    console.error('[Departments POST]', err);
    res.status(500).json({ error: 'Failed to create department.' });
  }
});

// PATCH /api/departments/:id — super_admin only. Renames or (de)activates.
// Deactivation is blocked while any active, non-expired renewal still
// references the department, per the explicit policy documented in the plan.
router.patch('/:id', authenticateToken, requireRole('super_admin'), async (req, res) => {
  const departmentId = parseInt(req.params.id, 10);
  if (isNaN(departmentId)) return res.status(400).json({ error: 'Valid department ID is required.' });
  const { name, is_active } = req.body;
  try {
    const { rows: existing } = await db.query('SELECT * FROM departments WHERE id = $1', [departmentId]);
    if (existing.length === 0) return res.status(404).json({ error: 'Department not found.' });

    if (is_active === false && existing[0].is_active) {
      const { rows: blocking } = await db.query(
        `SELECT COUNT(*) as count FROM renewals WHERE department_id = $1 AND is_deleted = FALSE AND status != 'Expired'`,
        [departmentId]
      );
      const count = parseInt(blocking[0].count, 10);
      if (count > 0) {
        return res.status(400).json({ error: `Cannot deactivate: ${count} active, non-expired renewal(s) still reference this department.` });
      }

      const { rows: activeUsers } = await db.query(
        `SELECT COUNT(*) as count FROM users WHERE department_id = $1 AND is_active = TRUE`,
        [departmentId]
      );
      const userCount = parseInt(activeUsers[0].count, 10);
      if (userCount > 0) {
        return res.status(400).json({ error: `Cannot archive: ${userCount} active user(s) are assigned to this department. Reassign them first.` });
      }
    }

    const fields = [];
    const params = [];
    if (typeof name === 'string' && name.trim()) {
      params.push(name.trim());
      fields.push(`name = $${params.length}`);
      params.push(slugify(name));
      fields.push(`slug = $${params.length}`);
    }
    if (typeof is_active === 'boolean') {
      params.push(is_active);
      fields.push(`is_active = $${params.length}`);
    }
    if (fields.length === 0) {
      return res.status(400).json({ error: 'No valid fields to update.' });
    }
    params.push(departmentId);
    const { rows } = await db.query(
      `UPDATE departments SET ${fields.join(', ')} WHERE id = $${params.length} RETURNING id, name, slug, is_active, created_at`,
      params
    );

    const tenantId = req.user?.tenantId || req.tenant?.id;
    await db.query(
      `INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details, tenant_id) VALUES ($1, 'update', 'department', $2, $3, $4)`,
      [req.user.id, String(departmentId), `Updated department: ${rows[0].name}`, tenantId]
    );

    res.json(rows[0]);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A department with this name already exists.' });
    }
    console.error('[Departments PATCH]', err);
    res.status(500).json({ error: 'Failed to update department.' });
  }
});

// GET /api/departments/:id — full department detail: service breakdown
// (revenue/profit/margin/conversion per service), pipeline funnel (status
// counts), monthly profit trend, and a summary of user traffic-light
// standing. super_admin or the department's own dept_admin/user only —
// financial detail (purchase cost) is included for dept_admin too, per
// policy: dept_admin sees full financial detail for their own department.
router.get('/:id', authenticateToken, requireRole('super_admin', 'dept_admin', 'user'), async (req, res) => {
  const departmentId = parseInt(req.params.id, 10);
  if (!assertDeptAccess(req, res, departmentId)) return;
  try {
    const { rows: deptRows } = await db.query('SELECT * FROM departments WHERE id = $1', [departmentId]);
    if (deptRows.length === 0) return res.status(404).json({ error: 'Department not found.' });

    const [serviceRows, pipelineRows, trendRows, userPerf, responseTimeRows, serviceMixRows, activityTrendRows] = await Promise.all([
      // Service breakdown — revenue, profit, margin %, and conversion rate
      // per normalized service (category), ranked by margin so a high-
      // volume/low-margin service doesn't look artificially "better" than a
      // low-volume/high-margin one.
      db.query(`
        SELECT c.id, c.name, c.is_active,
          COUNT(r.id)::int as renewal_count,
          COALESCE(SUM(r.value), 0)::float as revenue,
          COALESCE(SUM(r.purchase_cost), 0)::float as purchase_cost,
          COALESCE(SUM(r.profit), 0)::float as profit,
          COUNT(*) FILTER (WHERE r.status = 'Renewed' OR r.renewal_confirmation = 'renewed')::int as renewed_count,
          COUNT(*) FILTER (WHERE r.status = 'Expired')::int as expired_count
        FROM categories c
        LEFT JOIN renewals r ON r.category_id = c.id AND r.is_deleted = false
        WHERE c.department_id = $1
        GROUP BY c.id, c.name, c.is_active
        ORDER BY c.name ASC
      `, [departmentId]),
      // Pipeline funnel — renewal_confirmation stage counts, turning that
      // status column into an actual funnel.
      db.query(`
        SELECT COALESCE(renewal_confirmation, 'pending') as stage, COUNT(*)::int as count
        FROM renewals
        WHERE department_id = $1 AND is_deleted = false
        GROUP BY stage
      `, [departmentId]),
      // Monthly profit trend for this department only.
      db.query(`
        SELECT to_char(renewal_date, 'YYYY-MM') as month,
          COALESCE(SUM(value), 0)::float as revenue,
          COALESCE(SUM(profit), 0)::float as profit
        FROM renewals
        WHERE department_id = $1 AND is_deleted = false AND renewal_date IS NOT NULL
          AND renewal_date <= (CURRENT_DATE + INTERVAL '12 months')::date
        GROUP BY month
        ORDER BY month ASC
        LIMIT 16
      `, [departmentId]),
      computeUserPerformance(departmentId),
      // Response-time distribution — how long after a renewal enters the
      // queue does the first logged action happen, bucketed so one outlier
      // (a renewal untouched for 60 days) doesn't hide inside an average.
      // Same >= guard as computeUserPerformance for backfilled/imported
      // history whose timestamps can predate created_at.
      db.query(`
        WITH first_action AS (
          SELECT r.id, r.created_at, MIN(rh.performed_at) as first_action_at
          FROM renewals r
          JOIN renewal_history rh ON rh.renewal_id = r.id
          WHERE r.department_id = $1 AND r.is_deleted = false
          GROUP BY r.id, r.created_at
          HAVING MIN(rh.performed_at) >= r.created_at
        )
        SELECT
          COUNT(*) FILTER (WHERE EXTRACT(EPOCH FROM (first_action_at - created_at)) / 86400 < 1) as same_day,
          COUNT(*) FILTER (WHERE EXTRACT(EPOCH FROM (first_action_at - created_at)) / 86400 >= 1 AND EXTRACT(EPOCH FROM (first_action_at - created_at)) / 86400 < 4) as d1_3,
          COUNT(*) FILTER (WHERE EXTRACT(EPOCH FROM (first_action_at - created_at)) / 86400 >= 4 AND EXTRACT(EPOCH FROM (first_action_at - created_at)) / 86400 < 8) as d4_7,
          COUNT(*) FILTER (WHERE EXTRACT(EPOCH FROM (first_action_at - created_at)) / 86400 >= 8 AND EXTRACT(EPOCH FROM (first_action_at - created_at)) / 86400 < 15) as d8_14,
          COUNT(*) FILTER (WHERE EXTRACT(EPOCH FROM (first_action_at - created_at)) / 86400 >= 15) as d15_plus,
          (SELECT COUNT(*) FROM renewals r2 WHERE r2.department_id = $1 AND r2.is_deleted = false
             AND NOT EXISTS (SELECT 1 FROM renewal_history rh2 WHERE rh2.renewal_id = r2.id)) as never_touched
        FROM first_action
      `, [departmentId]),
      // Service mix per rep — which reps are working which services, useful
      // for telling a skill issue apart from "handed the worst-margin
      // service line".
      db.query(`
        SELECT u.id as user_id, u.full_name, c.name as service_name, COUNT(r.id)::int as renewal_count
        FROM users u
        JOIN renewals r ON (LOWER(r.owner) = LOWER(u.full_name) OR LOWER(r.sales_email) = LOWER(u.email))
        LEFT JOIN categories c ON c.id = r.category_id
        WHERE u.department_id = $1 AND u.role = 'user' AND r.department_id = $1 AND r.is_deleted = false
        GROUP BY u.id, u.full_name, c.name
        ORDER BY u.full_name ASC, renewal_count DESC
      `, [departmentId]),
      // Weekly activity volume for the last 8 weeks — a simple "are we
      // improving" trend derived from renewal_history, independent of
      // revenue timing (revenue/profit trend already exists above).
      db.query(`
        SELECT to_char(date_trunc('week', rh.performed_at), 'YYYY-MM-DD') as week_start, COUNT(*)::int as action_count
        FROM renewal_history rh
        JOIN renewals r ON r.id = rh.renewal_id
        WHERE r.department_id = $1
          AND rh.performed_at >= (CURRENT_DATE - INTERVAL '8 weeks')
        GROUP BY week_start
        ORDER BY week_start ASC
      `, [departmentId]),
    ]);

    const services = serviceRows.rows.map((s) => {
      const finished = s.renewed_count + s.expired_count;
      return {
        id: s.id,
        name: s.name,
        isActive: s.is_active,
        renewalCount: s.renewal_count,
        revenue: s.revenue,
        purchaseCost: s.purchase_cost,
        profit: s.profit,
        marginPct: s.revenue > 0 ? Math.round((s.profit / s.revenue) * 1000) / 10 : 0,
        conversionRatePct: finished > 0 ? Math.round((s.renewed_count / finished) * 1000) / 10 : 0,
      };
    }).sort((a, b) => b.marginPct - a.marginPct);

    const rt = responseTimeRows.rows[0] || {};
    const responseTimeDistribution = [
      { label: 'Same day', count: parseInt(rt.same_day || 0, 10) },
      { label: '1-3 days', count: parseInt(rt.d1_3 || 0, 10) },
      { label: '4-7 days', count: parseInt(rt.d4_7 || 0, 10) },
      { label: '8-14 days', count: parseInt(rt.d8_14 || 0, 10) },
      { label: '15+ days', count: parseInt(rt.d15_plus || 0, 10) },
      { label: 'Never touched', count: parseInt(rt.never_touched || 0, 10) },
    ];

    // Group flat (user, service, count) rows into one row per rep with a
    // services array — easier for the frontend to render as a small table.
    const serviceMixByUser = new Map();
    for (const row of serviceMixRows.rows) {
      if (!serviceMixByUser.has(row.user_id)) {
        serviceMixByUser.set(row.user_id, { userId: row.user_id, fullName: row.full_name, services: [] });
      }
      if (row.service_name) {
        serviceMixByUser.get(row.user_id).services.push({ name: row.service_name, count: row.renewal_count });
      }
    }

    res.json({
      department: deptRows[0],
      services,
      pipeline: pipelineRows.rows,
      monthlyTrend: trendRows.rows,
      activityTrend: activityTrendRows.rows,
      responseTimeDistribution,
      serviceMix: Array.from(serviceMixByUser.values()),
      users: userPerf,
      userSummary: {
        total: userPerf.length,
        stalled: userPerf.filter((u) => u.trafficLight === 'stalled').length,
        needsAttention: userPerf.filter((u) => u.trafficLight === 'needs_attention').length,
        onTrack: userPerf.filter((u) => u.trafficLight === 'on_track').length,
      },
    });
  } catch (err) {
    console.error('[Department detail GET]', err);
    res.status(500).json({ error: 'Failed to fetch department detail.' });
  }
});

// GET /api/departments/:id/users — every user in the department with their
// individual performance stats + traffic-light status, sorted so stalled
// reps surface first (matches the admin's actual question: who needs
// attention right now).
router.get('/:id/users', authenticateToken, requireRole('super_admin', 'dept_admin', 'user'), async (req, res) => {
  const departmentId = parseInt(req.params.id, 10);
  if (!assertDeptAccess(req, res, departmentId)) return;
  try {
    const dept = await db.query('SELECT id FROM departments WHERE id = $1', [departmentId]);
    if (dept.rows.length === 0) return res.status(404).json({ error: 'Department not found.' });

    const users = await computeUserPerformance(departmentId);
    const order = { stalled: 0, needs_attention: 1, on_track: 2 };
    users.sort((a, b) => order[a.trafficLight] - order[b.trafficLight]);
    res.json(users);
  } catch (err) {
    console.error('[Department users GET]', err);
    res.status(500).json({ error: 'Failed to fetch department users.' });
  }
});

// GET /api/departments/:id/services — super_admin, or the dept_admin / user of that department.
router.get('/:id/services', authenticateToken, requireRole('super_admin', 'dept_admin', 'user'), async (req, res) => {
  const departmentId = parseInt(req.params.id, 10);
  if (!assertDeptAccess(req, res, departmentId)) return;
  try {
    const { rows } = await db.query(`
      SELECT c.id, c.name, c.slug, c.group_name, c.assigned_user_id, c.is_active, c.created_at, c.department_id,
        u.full_name as assigned_user_name, u.email as assigned_user_email, u.avatar_color as assigned_user_avatar,
        0 as user_count,
        (SELECT COUNT(*)::int FROM renewals r WHERE r.category_id = c.id AND r.is_deleted = false) as renewal_count
      FROM categories c
      LEFT JOIN users u ON u.id = c.assigned_user_id
      WHERE c.department_id = $1
      ORDER BY COALESCE(c.group_name, '') ASC, c.name ASC
    `, [departmentId]);
    res.json(rows);
  } catch (err) {
    console.error('[Services GET]', err);
    res.status(500).json({ error: 'Failed to fetch services.' });
  }
});

// POST /api/departments/:id/services — super_admin, or the dept_admin / team user of that department.
// Adding services is unlimited across all subscription tiers.
router.post('/:id/services', authenticateToken, requireRole('super_admin', 'dept_admin', 'user'), async (req, res) => {
  const departmentId = parseInt(req.params.id, 10);
  if (!assertDeptAccess(req, res, departmentId)) return;
  const {
    name,
    group_name = null,
    assigned_user_id = null,
    default_plan_period = '1 year',
    default_notice_days = 30,
    default_purchase_cost = 0.00,
    default_sales_price = 0.00,
    target_margin_pct = 20.00,
    active = true,
  } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'Service name is required.' });
  }
  const slug = slugify(name);
  if (!slug) {
    return res.status(400).json({ error: 'Service name must contain at least one alphanumeric character.' });
  }
  try {
    const { rows: dept } = await db.query('SELECT id, is_active FROM departments WHERE id = $1', [departmentId]);
    if (dept.length === 0) return res.status(404).json({ error: 'Department not found.' });
    if (!dept[0].is_active) return res.status(400).json({ error: 'Cannot add a service to an inactive department.' });

    const finalUserId = assigned_user_id ? parseInt(assigned_user_id, 10) : null;
    const finalGroupName = group_name && String(group_name).trim() ? String(group_name).trim() : null;

    const tenantId = req.user?.tenantId || req.tenant?.id;
    const { rows } = await db.query(
      `INSERT INTO categories (
        department_id, name, slug, group_name, assigned_user_id, created_by,
        default_plan_period, default_notice_days, default_purchase_cost, default_sales_price, target_margin_pct, active, is_active, tenant_id
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12, $13)
       RETURNING id, department_id, name, slug, group_name, assigned_user_id, is_active, active, default_plan_period, default_notice_days, default_purchase_cost, default_sales_price, target_margin_pct, created_at`,
      [departmentId, name.trim(), slug, finalGroupName, finalUserId, req.user.id, default_plan_period, default_notice_days, default_purchase_cost, default_sales_price, target_margin_pct, active, tenantId]
    );

    // If assigned_user_id specified, link user category or department
    if (finalUserId) {
      await db.query(
        `UPDATE users SET department_id = $1 WHERE id = $2`,
        [departmentId, finalUserId]
      );
    }

    await db.query(
      `INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details, tenant_id) VALUES ($1, 'create', 'category', $2, $3, $4)`,
      [req.user.id, String(rows[0].id), `Created service "${rows[0].name}" in department ${departmentId}`, tenantId]
    );

    res.status(201).json(rows[0]);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A service with this name already exists in this department.' });
    }
    console.error('[Services POST]', err);
    res.status(500).json({ error: 'Failed to create service.' });
  }
});

// POST /api/departments/:id/service-groups/merge — merge multiple services into a group and assign a single user
router.post('/:id/service-groups/merge', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  const departmentId = parseInt(req.params.id, 10);
  if (!assertDeptAccess(req, res, departmentId)) return;
  const { group_name, service_ids, assigned_user_id } = req.body;
  if (!group_name || !group_name.trim()) {
    return res.status(400).json({ error: 'Group name is required.' });
  }
  if (!Array.isArray(service_ids) || service_ids.length === 0) {
    return res.status(400).json({ error: 'Select at least one service to merge into a group.' });
  }

  try {
    const finalUserId = assigned_user_id ? parseInt(assigned_user_id, 10) : null;
    const cleanGroupName = group_name.trim();

    const { rows } = await db.query(
      `UPDATE categories
       SET group_name = $1, assigned_user_id = $2
       WHERE department_id = $3 AND id = ANY($4::int[])
       RETURNING id, name, slug, group_name, assigned_user_id`,
      [cleanGroupName, finalUserId, departmentId, service_ids]
    );

    if (finalUserId) {
      await db.query(
        `UPDATE users SET department_id = $1 WHERE id = $2 AND (department_id IS NULL OR department_id = $1)`,
        [departmentId, finalUserId]
      );
    }

    const tenantId = req.user?.tenantId || req.tenant?.id;
    await db.query(
      `INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details, tenant_id) VALUES ($1, 'update', 'category_group', $2, $3, $4)`,
      [req.user.id, String(departmentId), `Merged ${rows.length} service(s) into group "${cleanGroupName}" with assigned user ${finalUserId || 'none'}`, tenantId]
    );

    res.json({
      message: `Successfully merged ${rows.length} service(s) into "${cleanGroupName}".`,
      group_name: cleanGroupName,
      assigned_user_id: finalUserId,
      services: rows
    });
  } catch (err) {
    console.error('[Service Groups Merge POST]', err);
    res.status(500).json({ error: 'Failed to merge services into group.' });
  }
});

// PATCH /api/services/:id — super_admin, or the dept_admin owning the parent department.
// Mounted separately below at /api/services since it isn't nested under a department id.
export const servicesRouter = Router();

// GET /api/services — returns all active services with department info, group names, and assigned user
servicesRouter.get('/', authenticateToken, async (req, res) => {
  try {
    const isSuper = req.user.role === 'super_admin';
    let query = `
      SELECT c.id, c.name, c.slug, c.group_name, c.assigned_user_id, c.is_active, c.created_at, c.department_id,
        d.name as department_name,
        u.full_name as assigned_user_name, u.email as assigned_user_email, u.avatar_color as assigned_user_avatar,
        0 as user_count,
        (SELECT COUNT(*)::int FROM renewals r WHERE r.category_id = c.id AND r.is_deleted = false) as renewal_count
      FROM categories c
      JOIN departments d ON d.id = c.department_id
      LEFT JOIN users u ON u.id = c.assigned_user_id
    `;
    const params = [];
    if (!isSuper) {
      params.push(req.user.department_id || req.user.departmentId);
      query += ` WHERE c.department_id = $1`;
    }
    query += ` ORDER BY d.name ASC, COALESCE(c.group_name, '') ASC, c.name ASC`;
    const { rows } = await db.query(query, params);
    res.json(rows);
  } catch (err) {
    console.error('[Services GET ALL]', err);
    res.status(500).json({ error: 'Failed to fetch all services.' });
  }
});

servicesRouter.patch('/:id', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  const categoryId = parseInt(req.params.id, 10);
  const { name, is_active, group_name, assigned_user_id } = req.body;
  try {
    const { rows: existing } = await db.query('SELECT * FROM categories WHERE id = $1', [categoryId]);
    if (existing.length === 0) return res.status(404).json({ error: 'Service not found.' });
    if (!assertDeptAccess(req, res, existing[0].department_id)) return;

    if (is_active === false && existing[0].is_active) {
      const { rows: blocking } = await db.query(
        `SELECT COUNT(*) as count FROM renewals WHERE category_id = $1 AND is_deleted = FALSE AND status != 'Expired'`,
        [categoryId]
      );
      const count = parseInt(blocking[0].count, 10);
      if (count > 0) {
        return res.status(400).json({ error: `Cannot deactivate: ${count} active, non-expired renewal(s) still reference this service.` });
      }
    }

    const fields = [];
    const params = [];
    if (typeof name === 'string' && name.trim()) {
      params.push(name.trim());
      fields.push(`name = $${params.length}`);
      params.push(slugify(name));
      fields.push(`slug = $${params.length}`);
    }
    if (group_name !== undefined) {
      params.push(group_name && String(group_name).trim() ? String(group_name).trim() : null);
      fields.push(`group_name = $${params.length}`);
    }
    if (assigned_user_id !== undefined) {
      params.push(assigned_user_id ? parseInt(assigned_user_id, 10) : null);
      fields.push(`assigned_user_id = $${params.length}`);
    }
    if (typeof is_active === 'boolean' || typeof req.body.active === 'boolean') {
      const activeVal = typeof is_active === 'boolean' ? is_active : req.body.active;
      params.push(activeVal);
      fields.push(`is_active = $${params.length}`);
      fields.push(`active = $${params.length}`);
    }
    if (req.body.default_plan_period !== undefined) {
      params.push(String(req.body.default_plan_period).trim());
      fields.push(`default_plan_period = $${params.length}`);
    }
    if (req.body.default_notice_days !== undefined) {
      params.push(parseInt(req.body.default_notice_days, 10) || 30);
      fields.push(`default_notice_days = $${params.length}`);
    }
    if (req.body.default_purchase_cost !== undefined) {
      params.push(parseFloat(req.body.default_purchase_cost) || 0.00);
      fields.push(`default_purchase_cost = $${params.length}`);
    }
    if (req.body.default_sales_price !== undefined) {
      params.push(parseFloat(req.body.default_sales_price) || 0.00);
      fields.push(`default_sales_price = $${params.length}`);
    }
    if (req.body.target_margin_pct !== undefined) {
      params.push(parseFloat(req.body.target_margin_pct) || 20.00);
      fields.push(`target_margin_pct = $${params.length}`);
    }
    if (fields.length === 0) {
      return res.status(400).json({ error: 'No valid fields to update.' });
    }
    params.push(categoryId);
    const { rows } = await db.query(
      `UPDATE categories SET ${fields.join(', ')} WHERE id = $${params.length}
       RETURNING id, department_id, name, slug, group_name, assigned_user_id, is_active, active, default_plan_period, default_notice_days, default_purchase_cost, default_sales_price, target_margin_pct, created_at`,
      params
    );

    if (assigned_user_id) {
      await db.query(
        `UPDATE users SET department_id = $1, category_id = COALESCE(category_id, $2) WHERE id = $3`,
        [existing[0].department_id, categoryId, parseInt(assigned_user_id, 10)]
      );
    }

    const tenantId = req.user?.tenantId || req.tenant?.id;
    await db.query(
      `INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details, tenant_id) VALUES ($1, 'update', 'category', $2, $3, $4)`,
      [req.user.id, String(categoryId), `Updated service: ${rows[0].name}`, tenantId]
    );

    res.json(rows[0]);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A service with this name already exists in this department.' });
    }
    console.error('[Services PATCH]', err);
    res.status(500).json({ error: 'Failed to update service.' });
  }
});

export default router;
