import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';
import { isAdminLike } from '../utils/scope.js';
import { logAudit } from '../utils/auditLogger.js';
import { assertWithinPlan, incrementUsage } from '../services/planService.js';
import { hashPassword } from '../utils/passwordPolicy.js';
import { resetMfa } from '../services/mfaService.js';
import { getMfaPolicy, saveMfaPolicy, POLICY_ROLES, mfaDisabledGlobally } from '../services/mfaPolicy.js';

const router = Router();

// super_admin manages any user; dept_admin manages only users within their
// own department (enforced per-route below, not just here) — a `user` role
// never reaches these routes at all.
const adminOnly = (req, res, next) => {
  if (!isAdminLike(req.user.role)) return res.status(403).json({ error: 'Admin access required.' });
  next();
};

const VALID_ROLES = ['super_admin', 'ceo', 'dept_admin', 'user', 'infra_manager'];
const AVATAR_COLORS = ['#6366f1', '#8b5cf6', '#ec4899', '#f59e0b', '#10b981', '#3b82f6', '#ef4444', '#14b8a6'];


// ── Infra Manager (read-only profile limited to ticked departments) ───────────
/** Keeps only valid, active departments of this tenant. */
async function cleanInfraDepartments(tenantId, ids) {
  const wanted = [...new Set((Array.isArray(ids) ? ids : []).map((n) => parseInt(n, 10)).filter(Number.isInteger))];
  if (wanted.length === 0) return [];
  const { rows } = await db.query(
    'SELECT id FROM departments WHERE tenant_id = $1 AND id = ANY($2) AND is_active = TRUE', [tenantId, wanted]);
  return rows.map((r) => r.id);
}

async function replaceInfraDepartments(tenantId, userId, deptIds) {
  await db.query('DELETE FROM infra_manager_departments WHERE user_id = $1', [userId]);
  for (const d of deptIds) {
    await db.query(
      'INSERT INTO infra_manager_departments (tenant_id, user_id, department_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
      [tenantId, userId, d]);
  }
}

async function infraManagerExists(tenantId, exceptUserId = null) {
  const { rows } = await db.query(
    "SELECT id, full_name, email FROM users WHERE tenant_id = $1 AND role = 'infra_manager' AND is_active = TRUE AND id <> COALESCE($2, -1)",
    [tenantId, exceptUserId]);
  return rows[0] || null;
}

// A dept_admin can only ever create/promote users to the 'user' role, and
// only within their own department — they must never be able to mint another
// dept_admin or super_admin, touch admin accounts, or touch another department's roster.
async function assertDeptAdminScope(req, res, targetUserId) {
  if (req.user.role !== 'dept_admin') return true; // super_admin unrestricted
  const { rows } = await db.query('SELECT department_id, role FROM users WHERE id = $1', [targetUserId]);
  if (rows.length === 0) {
    res.status(404).json({ error: 'User not found.' });
    return false;
  }
  if (rows[0].role === 'super_admin' || rows[0].role === 'dept_admin' || rows[0].role === 'ceo') {
    res.status(403).json({ error: 'Dept admins cannot modify admin or executive accounts.' });
    return false;
  }
  if (rows[0].department_id !== req.user.departmentId) {
    res.status(403).json({ error: 'You do not have access to users outside your department.' });
    return false;
  }
  return true;
}

// GET /api/admin/users
router.get('/', authenticateToken, adminOnly, async (req, res) => {
  try {
    const params = [];
    let whereClause = '';
    if (req.user.role === 'dept_admin') {
      params.push(req.user.departmentId);
      whereClause = 'WHERE u.department_id = $1';
    }
    const { rows } = await db.query(
      `SELECT u.id, u.username, u.email, u.full_name, u.role, u.avatar_color, u.is_active, u.created_at, u.department_id, u.category_id,
              u.must_change_password, u.failed_login_attempts, u.locked_until,
              EXISTS (SELECT 1 FROM user_mfa_factors mf WHERE mf.user_id = u.id AND mf.factor_type = 'totp' AND mf.is_enrolled = TRUE) AS mfa_enrolled,
              ARRAY(SELECT imd.department_id FROM infra_manager_departments imd WHERE imd.user_id = u.id ORDER BY imd.department_id) AS infra_department_ids,
              CASE WHEN u.locked_until IS NOT NULL AND u.locked_until > CURRENT_TIMESTAMP THEN TRUE ELSE FALSE END AS is_locked,
              d.name AS department_name, c.name AS category_name
       FROM users u
       LEFT JOIN departments d ON u.department_id = d.id
       LEFT JOIN categories c ON u.category_id = c.id
       ${whereClause} ORDER BY u.is_active DESC, u.role, u.full_name`,
      params
    );
    res.json(rows);
  } catch (err) {
    console.error('[Admin Users GET]', err);
    res.status(500).json({ error: 'Failed to fetch users.' });
  }
});

// POST /api/admin/users
router.post('/', authenticateToken, adminOnly, async (req, res) => {
  const { email, full_name, role, department_id, category_id, temp_password, infra_department_ids } = req.body;
  if (!email || !full_name || !role) {
    return res.status(400).json({ error: 'Email, full name, and role are required.' });
  }
  if (!VALID_ROLES.includes(role)) {
    return res.status(400).json({ error: 'Invalid role.' });
  }

  // 1. Super Admin is strictly ONE person (onboarded via platform console)
  if (role === 'super_admin') {
    return res.status(403).json({
      error: 'There can only be one Super Admin per organization. Additional Super Admins cannot be created.'
    });
  }

  let infraDeptIds = [];
  let finalDepartmentId = department_id ? parseInt(department_id, 10) : null;
  const finalCategoryId = null; // users are not assigned a service; they add services themselves

  if (req.user.role === 'dept_admin') {
    if (role !== 'user') {
      return res.status(403).json({ error: 'Dept admins can only create users with the "user" role.' });
    }
    finalDepartmentId = req.user.departmentId;
  } else {
    // super_admin
    // 2. CEO is strictly ONE person
    if (role === 'ceo') {
      const { rows: existingCeo } = await db.query(
        "SELECT id, full_name, email FROM users WHERE role = 'ceo' AND is_active = TRUE"
      );
      if (existingCeo.length > 0) {
        return res.status(400).json({
          error: `A CEO is already assigned (${existingCeo[0].full_name} <${existingCeo[0].email}>). Only one CEO is allowed.`
        });
      }
      finalDepartmentId = null;
    } else if (role === 'dept_admin') {
      if (!finalDepartmentId) {
        return res.status(400).json({ error: 'A department is required for dept_admin users.' });
      }
    } else if (role === 'user') {
      if (!finalDepartmentId) {
        return res.status(400).json({ error: 'A department is required for Team User accounts. Please select or create a department first.' });
      }
    } else if (role === 'infra_manager') {
      // Strictly ONE Infra Manager per organisation, on every plan; sees only the ticked departments.
      const existing = await infraManagerExists(req.user.tenantId);
      if (existing) {
        return res.status(400).json({ error: `An Infra Manager is already assigned (${existing.full_name} <${existing.email}>). Only one Infra Manager is allowed.` });
      }
      infraDeptIds = await cleanInfraDepartments(req.user.tenantId, infra_department_ids);
      if (infraDeptIds.length === 0) {
        return res.status(400).json({ error: 'Tick at least one department whose renewals the Infra Manager may see.' });
      }
      finalDepartmentId = null;
    }
  }

  try {
    const normalizedEmail = email.toLowerCase().trim();

    // D-02: Check if user already exists — creating a user must NEVER modify an existing user
    const { rows: existingUsers } = await db.query(
      'SELECT id FROM users WHERE LOWER(email) = $1',
      [normalizedEmail]
    );

    if (existingUsers.length > 0) {
      return res.status(409).json({ error: `A user with email "${normalizedEmail}" already exists.` });
    }

    // M6: Plan limit enforcement for user seats (the Infra Manager is an included profile and uses no seat)
    const tenantId = req.user?.tenantId || req.tenant?.id;
    const planCheckClient = await db.connect();
    try {
      await planCheckClient.query('BEGIN');
      if (role !== 'infra_manager') await assertWithinPlan(planCheckClient, tenantId, 'user', 1);
      await planCheckClient.query('COMMIT');
    } catch (planErr) {
      await planCheckClient.query('ROLLBACK');
      planCheckClient.release();
      if (planErr.code === 'PLAN_LIMIT') {
        return res.status(402).json({
          code: 'PLAN_LIMIT',
          resource: planErr.resource,
          limit: planErr.limit,
          used: planErr.used,
          message: `You have reached the user seat limit of ${planErr.limit} for your current plan. Please upgrade to add more users.`,
          upgradeUrl: '/billing',
        });
      }
      throw planErr;
    } finally {
      planCheckClient.release();
    }

    // New user: ensure collision-safe username
    let baseUsername = normalizedEmail.split('@')[0].replace(/[^a-z0-9]/g, '_');
    if (!baseUsername) baseUsername = 'user';
    let username = baseUsername;
    let count = 1;
    while (true) {
      const { rows: nameCheck } = await db.query('SELECT id FROM users WHERE username = $1', [username]);
      if (nameCheck.length === 0) break;
      username = `${baseUsername}_${count++}`;
    }

    // Temporary password handling
    const effectiveTempPassword = temp_password && temp_password.trim()
      ? temp_password.trim()
      : `Temp@${crypto.randomInt(100000, 999999)}`;
    const hashedPassword = await hashPassword(effectiveTempPassword);

    // Generate secure 32-byte invitation token
    const rawInviteToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawInviteToken).digest('hex');
    const avatar_color = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];

    const { rows } = await db.query(
      `INSERT INTO users (
         username, email, password, full_name, role, avatar_color, is_active,
         department_id, category_id, invitation_token_hash, invitation_expires_at,
         must_change_password, failed_login_attempts, consecutive_failed_logins
       )
       VALUES ($1, $2, $3, $4, $5, $6, TRUE, $7, $8, $9, CURRENT_TIMESTAMP + INTERVAL '72 hours', TRUE, 0, 0)
       RETURNING id, username, email, full_name, role, avatar_color, is_active, department_id, category_id, must_change_password`,
      [username, normalizedEmail, hashedPassword, full_name.trim(), role, avatar_color, finalDepartmentId, finalCategoryId, tokenHash]
    );

    const newUser = rows[0];

    // M6: Increment user usage counter
    if (role === 'infra_manager') await replaceInfraDepartments(tenantId, newUser.id, infraDeptIds);
    else incrementUsage(tenantId, 'user', 1).catch(e => console.error('[incrementUsage user]', e));

    await db.query(
      `INSERT INTO activity_logs (user_id, action, entity_type, details) VALUES ($1, 'create', 'user', $2)`,
      [req.user.id, `Admin added new user: ${email} (${role}) with temporary credentials`]
    );

    await logAudit(req, {
      action: 'user.created',
      targetType: 'user',
      targetId: newUser.id,
      after: { email: newUser.email, role: newUser.role, fullName: newUser.full_name }
    });

    // Send invitation email with credentials and temporary password
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3001';
    const loginUrl = `${frontendUrl}/login`;
    const setPasswordUrl = `${frontendUrl}/set-password?token=${rawInviteToken}`;

    try {
      const { sendEmail } = await import('../services/emailService.js');
      const emailResult = await sendEmail({
        to: normalizedEmail,
        subject: 'Welcome to RMT — Your Login Credentials',
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; color: #1e293b;">
            <h2 style="color: #6366f1; margin-bottom: 8px;">Welcome to RMT</h2>
            <p>Hello ${full_name.trim()},</p>
            <p>Your account on the Renewal Management Tracker has been created with role <strong>${role}</strong>.</p>
            
            <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 20px 0;">
              <p style="margin: 0 0 6px 0; font-size: 13px; color: #64748b;"><strong>Username / Email:</strong> ${normalizedEmail}</p>
              <p style="margin: 0; font-size: 13px; color: #64748b;"><strong>Temporary Password:</strong> <code style="font-family: monospace; font-size: 15px; font-weight: bold; color: #4338ca; background: #e0e7ff; padding: 2px 6px; border-radius: 4px;">${effectiveTempPassword}</code></p>
            </div>

            <p style="font-size: 13px; color: #475569;">
              You will be prompted to create your permanent password immediately upon your first sign in.
            </p>

            <div style="margin: 24px 0;">
              <a href="${loginUrl}" style="background-color: #6366f1; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">Sign In to Your Workspace</a>
            </div>

            <p style="color: #94a3b8; font-size: 12px;">You may also set your password directly via this activation link: <a href="${setPasswordUrl}" style="color: #6366f1;">Set Password Directly</a></p>
          </div>
        `,
      });

      const recipientType = role === 'user' ? 'sales' : 'admin';
      await db.query(`
        INSERT INTO email_logs (recipient_email, recipient_type, email_type, subject, status, error_message)
        VALUES ($1, $2, 'account_invitation', 'Welcome to RMT — Your Login Credentials', $3, $4)
      `, [normalizedEmail, recipientType, emailResult.success ? 'sent' : 'failed', emailResult.error || null]);
    } catch (mailErr) {
      console.warn(`[User Invitation] Could not send invite email to ${normalizedEmail} (non-blocking):`, mailErr.message);
    }

    res.status(201).json({
      ...newUser,
      infra_department_ids: infraDeptIds,
      tempPassword: effectiveTempPassword,
      message: 'User registered successfully. Temporary password issued.'
    });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A user with this email already exists.' });
    }
    console.error('[Admin Users POST]', err);
    res.status(500).json({ error: 'Failed to create user.' });
  }
});

// PATCH /api/admin/users/:id — update user profile, role, department, service
router.patch('/:id', authenticateToken, adminOnly, async (req, res) => {
  const userId = parseInt(req.params.id, 10);
  if (!(await assertDeptAdminScope(req, res, userId))) return;

  const { full_name, role, department_id, category_id, infra_department_ids } = req.body;
  const fields = [];
  let newInfraDepts = null; // set when the Infra Manager's department list must be rewritten
  let leavingInfra = false;
  const params = [];

  if (typeof full_name === 'string' && full_name.trim()) {
    params.push(full_name.trim());
    fields.push(`full_name = $${params.length}`);
  }

  if (role && VALID_ROLES.includes(role)) {
    if (req.user.role === 'dept_admin' && role !== 'user') {
      return res.status(403).json({ error: 'Dept admins can only assign the "user" role.' });
    }
    if (role === 'super_admin') {
      const { rows: curr } = await db.query('SELECT role FROM users WHERE id = $1', [userId]);
      if (curr.length > 0 && curr[0].role !== 'super_admin') {
        return res.status(403).json({ error: 'Only one Super Admin is permitted per organization.' });
      }
    }
    if (role === 'ceo') {
      const { rows: otherCeo } = await db.query(
        "SELECT id, full_name FROM users WHERE role = 'ceo' AND id != $1 AND is_active = TRUE",
        [userId]
      );
      if (otherCeo.length > 0) {
        return res.status(400).json({ error: 'A CEO is already assigned. Only one CEO is allowed.' });
      }
    }
    const { rows: curRole } = await db.query('SELECT role FROM users WHERE id = $1', [userId]);
    if (role === 'infra_manager') {
      if (req.user.role !== 'super_admin') return res.status(403).json({ error: 'Only a Super Admin can assign the Infra Manager profile.' });
      const existing = await infraManagerExists(req.user.tenantId, userId);
      if (existing) {
        return res.status(400).json({ error: `An Infra Manager is already assigned (${existing.full_name}). Only one Infra Manager is allowed.` });
      }
      newInfraDepts = await cleanInfraDepartments(req.user.tenantId, infra_department_ids);
      if (newInfraDepts.length === 0) return res.status(400).json({ error: 'Tick at least one department whose renewals the Infra Manager may see.' });
      params.push(null);
      fields.push(`department_id = $${params.length}`);
    } else if (curRole[0]?.role === 'infra_manager') {
      leavingInfra = true;
    }
    params.push(role);
    fields.push(`role = $${params.length}`);
  } else if (infra_department_ids !== undefined) {
    // Same role, new department list (only meaningful for the Infra Manager)
    const { rows: cur } = await db.query('SELECT role FROM users WHERE id = $1', [userId]);
    if (cur[0]?.role === 'infra_manager') {
      if (req.user.role !== 'super_admin') return res.status(403).json({ error: 'Only a Super Admin can change the Infra Manager\'s departments.' });
      newInfraDepts = await cleanInfraDepartments(req.user.tenantId, infra_department_ids);
      if (newInfraDepts.length === 0) return res.status(400).json({ error: 'Tick at least one department.' });
    }
  }

  if (department_id !== undefined && !(role === 'infra_manager')) {
    const deptId = department_id ? parseInt(department_id, 10) : null;
    params.push(deptId);
    fields.push(`department_id = $${params.length}`);
  }

  if (fields.length === 0) {
    return res.status(400).json({ error: 'No valid fields to update.' });
  }

  fields.push('updated_at = CURRENT_TIMESTAMP');
  params.push(userId);

  try {
    const { rows } = await db.query(
      `UPDATE users SET ${fields.join(', ')} WHERE id = $${params.length}
       RETURNING id, username, email, full_name, role, department_id, category_id, is_active, updated_at`,
      params
    );
    if (rows.length === 0) return res.status(404).json({ error: 'User not found.' });

    if (newInfraDepts) await replaceInfraDepartments(req.user.tenantId, userId, newInfraDepts);
    if (leavingInfra) await db.query('DELETE FROM infra_manager_departments WHERE user_id = $1', [userId]);

    await db.query(
      `INSERT INTO activity_logs (user_id, action, entity_type, details) VALUES ($1, 'update', 'user', $2)`,
      [req.user.id, `Admin updated user profile: ${rows[0].email}`]
    );

    res.json({ ...rows[0], infra_department_ids: newInfraDepts ?? undefined });
  } catch (err) {
    console.error('[Admin Users PATCH]', err);
    res.status(500).json({ error: 'Failed to update user.' });
  }
});

// PUT /api/admin/users/:id/role
router.put('/:id/role', authenticateToken, adminOnly, async (req, res) => {
  const { role } = req.body;
  if (!VALID_ROLES.includes(role)) {
    return res.status(400).json({ error: 'Invalid role.' });
  }
  if (req.user.role === 'dept_admin' && role !== 'user') {
    return res.status(403).json({ error: 'Dept admins can only assign the "user" role.' });
  }
  if (role === 'infra_manager') {
    return res.status(400).json({ error: 'Assign the Infra Manager profile from Edit User, where you also tick its departments.' });
  }
  if (!(await assertDeptAdminScope(req, res, req.params.id))) return;

  try {
    const targetUserId = parseInt(req.params.id, 10);
    // Last super admin guard & single super admin rule
    const { rows: targetUser } = await db.query('SELECT role, is_active FROM users WHERE id = $1', [targetUserId]);
    if (targetUser.length === 0) return res.status(404).json({ error: 'User not found.' });

    if (role === 'super_admin' && targetUser[0].role !== 'super_admin') {
      return res.status(403).json({ error: 'Only one Super Admin is permitted per organization.' });
    }

    if (targetUser[0].role === 'super_admin' && role !== 'super_admin') {
      const { rows: saCount } = await db.query("SELECT COUNT(*) as count FROM users WHERE role = 'super_admin' AND is_active = TRUE");
      if (parseInt(saCount[0].count, 10) <= 1) {
        return res.status(400).json({ error: 'Cannot demote the last remaining super_admin.' });
      }
    }

    if (role === 'ceo') {
      const { rows: otherCeo } = await db.query(
        "SELECT id FROM users WHERE role = 'ceo' AND id != $1 AND is_active = TRUE",
        [targetUserId]
      );
      if (otherCeo.length > 0) {
        return res.status(400).json({ error: 'A CEO is already assigned. Only one CEO is allowed.' });
      }
    }

    const { rows } = await db.query(
      `UPDATE users SET role = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2
       RETURNING id, email, full_name, role`,
      [role, req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'User not found.' });
    await db.query('DELETE FROM infra_manager_departments WHERE user_id = $1', [targetUserId]); // no longer an Infra Manager

    await db.query(
      `INSERT INTO activity_logs (user_id, action, entity_type, details) VALUES ($1, 'update', 'user', $2)`,
      [req.user.id, `Admin changed ${rows[0].email} role to ${role}`]
    );

    await logAudit(req, {
      action: 'user.role_updated',
      targetType: 'user',
      targetId: rows[0].id,
      after: { role }
    });

    res.json(rows[0]);
  } catch (err) {
    console.error('[Admin Users PUT role]', err);
    res.status(500).json({ error: 'Failed to update role.' });
  }
});

// DELETE /api/admin/users/:id  (permanent hard delete)
router.delete('/:id', authenticateToken, adminOnly, async (req, res) => {
  if (parseInt(req.params.id) === req.user.id) {
    return res.status(400).json({ error: 'You cannot delete your own account.' });
  }
  if (!(await assertDeptAdminScope(req, res, req.params.id))) return;
  try {
    const { rows: check } = await db.query(
      `SELECT id, email, role FROM users WHERE id = $1`,
      [req.params.id]
    );
    if (check.length === 0) return res.status(404).json({ error: 'User not found.' });

    if (check[0].role === 'super_admin') {
      const { rows: saCount } = await db.query("SELECT COUNT(*) as count FROM users WHERE role = 'super_admin' AND is_active = TRUE");
      if (parseInt(saCount[0].count, 10) <= 1) {
        return res.status(400).json({ error: 'Cannot delete the last remaining super_admin.' });
      }
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');

      // Nullify FK references to avoid constraint violations
      await client.query(`UPDATE renewals SET created_by = NULL WHERE created_by = $1`, [req.params.id]);
      await client.query(`UPDATE renewal_history SET performed_by = NULL WHERE performed_by = $1`, [req.params.id]);
      await client.query(`UPDATE activity_logs SET user_id = NULL WHERE user_id = $1`, [req.params.id]);
      await client.query(`UPDATE notifications SET user_id = NULL WHERE user_id = $1`, [req.params.id]);
      await client.query(`UPDATE visits SET cst_id = NULL WHERE cst_id = $1`, [req.params.id]);
      await client.query(`UPDATE automation_logs SET performed_by = NULL WHERE performed_by = $1`, [req.params.id]);
      await client.query(`UPDATE automation_settings SET updated_by = NULL WHERE updated_by = $1`, [req.params.id]);

      // Remove refresh tokens
      await client.query(`DELETE FROM refresh_tokens WHERE user_id = $1`, [req.params.id]);

      // Log action before deleting the user
      await client.query(
        `INSERT INTO activity_logs (user_id, action, entity_type, details) VALUES ($1, 'delete', 'user', $2)`,
        [req.user.id, `Admin permanently deleted user: ${check[0].email}`]
      );

      // Hard delete
      await client.query(`DELETE FROM users WHERE id = $1`, [req.params.id]);

      // Decrement / sync tenant usage
      if (req.tenant?.id) {
        await client.query(
          `UPDATE marslab_schema.tenant_usage 
           SET total_users = (SELECT COUNT(*) FROM marslab_schema.users WHERE tenant_id = $1),
               updated_at = CURRENT_TIMESTAMP
           WHERE tenant_id = $1`,
          [req.tenant.id]
        );
      }

      await logAudit(req, {
        action: 'user.deleted',
        targetType: 'user',
        targetId: req.params.id,
        before: { email: check[0].email }
      });

      await client.query('COMMIT');

      res.json({ message: 'User permanently deleted.' });
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('[Admin Users DELETE]', err);
    res.status(500).json({ error: 'Failed to delete user.' });
  }
});


// PUT /api/admin/users/:id/deactivate
router.put('/:id/deactivate', authenticateToken, adminOnly, async (req, res) => {
  if (parseInt(req.params.id) === req.user.id) {
    return res.status(400).json({ error: 'You cannot deactivate your own account.' });
  }
  if (!(await assertDeptAdminScope(req, res, req.params.id))) return;
  try {
    const { rows: check } = await db.query('SELECT id, email, role, is_active FROM users WHERE id = $1', [req.params.id]);
    if (check.length === 0) return res.status(404).json({ error: 'User not found.' });

    if (check[0].role === 'super_admin') {
      const { rows: saCount } = await db.query("SELECT COUNT(*) as count FROM users WHERE role = 'super_admin' AND is_active = TRUE");
      if (parseInt(saCount[0].count, 10) <= 1) {
        return res.status(400).json({ error: 'Cannot deactivate the last remaining super_admin.' });
      }
    }

    const { rows } = await db.query(
      `UPDATE users SET is_active = FALSE, updated_at = CURRENT_TIMESTAMP WHERE id = $1
       RETURNING id, email, role, is_active`,
      [req.params.id]
    );

    await db.query('UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = $1', [req.params.id]);
    await db.query('UPDATE refresh_tokens SET revoked = 1 WHERE user_id = $1', [req.params.id]);

    await db.query(
      `INSERT INTO activity_logs (user_id, action, entity_type, details) VALUES ($1, 'update', 'user', $2)`,
      [req.user.id, `Admin deactivated user: ${rows[0].email}`]
    );

    await logAudit(req, {
      action: 'user.deactivated',
      targetType: 'user',
      targetId: rows[0].id
    });

    res.json({ message: 'User deactivated.', user: rows[0] });
  } catch (err) {
    console.error('[Admin Users deactivate]', err);
    res.status(500).json({ error: 'Failed to deactivate user.' });
  }
});

// PUT /api/admin/users/:id/reactivate
router.put('/:id/reactivate', authenticateToken, adminOnly, async (req, res) => {
  if (!(await assertDeptAdminScope(req, res, req.params.id))) return;
  try {
    // Only one active Infra Manager per organisation: refuse politely instead of tripping the database rule.
    const { rows: target } = await db.query('SELECT role, tenant_id FROM users WHERE id = $1', [req.params.id]);
    if (target[0]?.role === 'infra_manager') {
      const other = await infraManagerExists(target[0].tenant_id, parseInt(req.params.id, 10));
      if (other) {
        return res.status(400).json({ error: `An Infra Manager is already active (${other.full_name}). Deactivate or remove them first; only one Infra Manager is allowed.` });
      }
    }
    const { rows } = await db.query(
      `UPDATE users SET is_active = TRUE, updated_at = CURRENT_TIMESTAMP WHERE id = $1
       RETURNING id, email`,
      [req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'User not found.' });

    await db.query(
      `INSERT INTO activity_logs (user_id, action, entity_type, details) VALUES ($1, 'update', 'user', $2)`,
      [req.user.id, `Admin reactivated user: ${rows[0].email}`]
    );

    res.json({ message: 'User reactivated.' });
  } catch (err) {
    console.error('[Admin Users reactivate]', err);
    res.status(500).json({ error: 'Failed to reactivate user.' });
  }
});

// DELETE /api/admin/users/:id/permanent  (hard delete — permanently removes from DB)
router.delete('/:id/permanent', authenticateToken, adminOnly, async (req, res) => {
  if (parseInt(req.params.id) === req.user.id) {
    return res.status(400).json({ error: 'You cannot permanently delete your own account.' });
  }
  if (!(await assertDeptAdminScope(req, res, req.params.id))) return;
  try {
    // Only allow permanent deletion of deactivated users
    const { rows: check } = await db.query(
      `SELECT id, email, role, is_active FROM users WHERE id = $1`,
      [req.params.id]
    );
    if (check.length === 0) return res.status(404).json({ error: 'User not found.' });
    if (check[0].is_active) {
      return res.status(400).json({ error: 'User must be deactivated before permanent deletion.' });
    }
    if (check[0].role === 'super_admin') {
      const { rows: saCount } = await db.query("SELECT COUNT(*) as count FROM users WHERE role = 'super_admin' AND is_active = TRUE");
      if (parseInt(saCount[0].count, 10) <= 1) {
        return res.status(400).json({ error: 'Cannot delete the last remaining super_admin.' });
      }
    }

    // Start transaction to safely handle referencing tables
    const client = await db.connect();
    try {
      await client.query('BEGIN');

      // Update referencing columns to NULL to avoid constraint violation
      await client.query(`UPDATE renewals SET created_by = NULL WHERE created_by = $1`, [req.params.id]);
      await client.query(`UPDATE renewal_history SET performed_by = NULL WHERE performed_by = $1`, [req.params.id]);
      await client.query(`UPDATE activity_logs SET user_id = NULL WHERE user_id = $1`, [req.params.id]);
      await client.query(`UPDATE notifications SET user_id = NULL WHERE user_id = $1`, [req.params.id]);
      await client.query(`UPDATE visits SET cst_id = NULL WHERE cst_id = $1`, [req.params.id]);
      await client.query(`UPDATE automation_logs SET performed_by = NULL WHERE performed_by = $1`, [req.params.id]);
      await client.query(`UPDATE automation_settings SET updated_by = NULL WHERE updated_by = $1`, [req.params.id]);

      // Revoke all refresh tokens
      await client.query(`DELETE FROM refresh_tokens WHERE user_id = $1`, [req.params.id]);

      // Log the permanent deletion action (performed by the current admin)
      await client.query(
        `INSERT INTO activity_logs (user_id, action, entity_type, details) VALUES ($1, 'delete', 'user', $2)`,
        [req.user.id, `Admin permanently deleted user: ${check[0].email}`]
      );

      // Permanently delete the user
      await client.query(`DELETE FROM users WHERE id = $1`, [req.params.id]);

      // Commit transaction
      await client.query('COMMIT');

      res.json({ message: 'User permanently deleted.' });
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('[Admin Users PERMANENT DELETE]', err);
    res.status(500).json({ error: 'Failed to permanently delete user.' });
  }
});

// POST /api/admin/users/:id/reset-password
// Allows Super Admin (or Dept Admin within their department) to set a new temporary password and unlock user
router.post('/:id/reset-password', authenticateToken, adminOnly, async (req, res) => {
  const targetUserId = parseInt(req.params.id, 10);
  if (!(await assertDeptAdminScope(req, res, targetUserId))) return;

  try {
    const { rows: userRows } = await db.query(
      'SELECT id, username, email, full_name, role FROM users WHERE id = $1',
      [targetUserId]
    );
    if (userRows.length === 0) return res.status(404).json({ error: 'User not found.' });
    const targetUser = userRows[0];

    const { temp_password } = req.body || {};
    const effectiveTemp = temp_password && temp_password.trim() ? temp_password.trim() : `Temp@${crypto.randomInt(100000, 999999)}`;
    const hashedPassword = await hashPassword(effectiveTemp);

    await db.query(
      `UPDATE users
       SET password = $1,
           must_change_password = TRUE,
           locked_until = NULL,
           failed_login_attempts = 0,
           consecutive_failed_logins = 0,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [hashedPassword, targetUserId]
    );

    // Revoke all existing sessions and refresh tokens
    await db.query('UPDATE user_sessions SET is_revoked = TRUE WHERE user_id = $1', [targetUserId]);
    await db.query('UPDATE refresh_tokens SET revoked = 1 WHERE user_id = $1', [targetUserId]);

    // Send email with temporary password
    try {
      const { sendEmail } = await import('../services/emailService.js');
      const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3001';
      await sendEmail({
        to: targetUser.email,
        subject: 'RMT — Password Reset by Administrator',
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; color: #1e293b;">
            <h2 style="color: #6366f1; margin-bottom: 8px;">Password Reset</h2>
            <p>Hello ${targetUser.full_name},</p>
            <p>Your administrator has reset your account password and unlocked your profile.</p>
            <div style="background-color: #f1f5f9; padding: 14px; border-radius: 8px; margin: 16px 0;">
              <p style="margin: 0; font-size: 13px; color: #64748b;">Temporary Password:</p>
              <p style="margin: 4px 0 0 0; font-family: monospace; font-size: 18px; font-weight: bold; color: #0f172a;">${effectiveTemp}</p>
            </div>
            <p style="font-size: 13px; color: #475569;">You will be prompted to create your own permanent password immediately upon signing in.</p>
            <p><a href="${frontendUrl}/login" style="background-color: #6366f1; color: white; padding: 10px 20px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">Sign In Now</a></p>
          </div>
        `
      }).catch(err => console.error('[reset-password email]', err.message));
    } catch (_) {}

    await logAudit(req, {
      action: 'user.temp_password_reset',
      targetType: 'user',
      targetId: targetUserId,
      after: { email: targetUser.email }
    });

    res.json({
      message: `Temporary password set for "${targetUser.full_name}". Account has been unlocked.`,
      tempPassword: effectiveTemp,
      user: targetUser
    });
  } catch (err) {
    console.error('[Admin Users Reset Password]', err);
    res.status(500).json({ error: 'Failed to reset password.' });
  }
});

// POST /api/admin/users/:id/unlock
// Unlocks an account locked due to too many failed attempts
router.post('/:id/unlock', authenticateToken, adminOnly, async (req, res) => {
  const targetUserId = parseInt(req.params.id, 10);
  if (!(await assertDeptAdminScope(req, res, targetUserId))) return;

  try {
    const { rows } = await db.query(
      `UPDATE users
       SET locked_until = NULL,
           failed_login_attempts = 0,
           consecutive_failed_logins = 0,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING id, full_name, email`,
      [targetUserId]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'User not found.' });

    await logAudit(req, {
      action: 'user.unlocked',
      targetType: 'user',
      targetId: targetUserId
    });

    res.json({ message: `User "${rows[0].full_name}" has been unlocked successfully.` });
  } catch (err) {
    console.error('[Admin Users Unlock]', err);
    res.status(500).json({ error: 'Failed to unlock user.' });
  }
});


// ── Authenticator-app (MFA) administration — Super Admin only ─────────────────
const superAdminOnly = (req, res, next) => {
  if (req.user.role !== 'super_admin') return res.status(403).json({ error: 'Super Admin access required.' });
  next();
};

// GET /api/admin/users/mfa-policy
router.get('/mfa-policy', authenticateToken, superAdminOnly, async (req, res) => {
  try {
    const policy = await getMfaPolicy(req.user.tenantId);
    res.json({ ...policy, availableRoles: POLICY_ROLES, enforcementOff: mfaDisabledGlobally() });
  } catch (err) {
    console.error('[MFA policy GET]', err);
    res.status(500).json({ error: 'Failed to load the MFA policy.' });
  }
});

// POST /api/admin/users/mfa-policy { requiredRoles, rememberDays, graceUntil }
router.post('/mfa-policy', authenticateToken, superAdminOnly, async (req, res) => {
  try {
    const policy = await saveMfaPolicy(req.user.tenantId, req.body || {}, req.user.id);
    await logAudit(req, { action: 'mfa.policy_updated', targetType: 'tenant', targetId: String(req.user.tenantId), after: policy });
    res.json({ ...policy, availableRoles: POLICY_ROLES, enforcementOff: mfaDisabledGlobally() });
  } catch (err) {
    console.error('[MFA policy POST]', err);
    res.status(500).json({ error: 'Failed to save the MFA policy.' });
  }
});

// POST /api/admin/users/:id/reset-mfa — lost phone: wipes the authenticator and remembered devices;
// the user scans a new QR code at their next sign-in.
router.post('/:id/reset-mfa', authenticateToken, superAdminOnly, async (req, res) => {
  const userId = parseInt(req.params.id, 10);
  try {
    const { rows } = await db.query('SELECT id, email, full_name, role FROM users WHERE id = $1', [userId]);
    if (rows.length === 0) return res.status(404).json({ error: 'User not found.' });
    await resetMfa('user', userId);
    await logAudit(req, { action: 'mfa.reset_by_admin', targetType: 'user', targetId: String(userId), after: { email: rows[0].email } });
    res.json({ success: true, message: `Authenticator reset for ${rows[0].full_name}. They will be asked to set it up again at their next sign-in.` });
  } catch (err) {
    console.error('[MFA reset]', err);
    res.status(500).json({ error: 'Failed to reset MFA.' });
  }
});

export default router;
