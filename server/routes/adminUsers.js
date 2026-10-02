import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';
import { isAdminLike } from '../utils/scope.js';
import { logAudit } from '../utils/auditLogger.js';
import { assertWithinPlan, incrementUsage } from '../services/planService.js';

const router = Router();

// super_admin manages any user; dept_admin manages only users within their
// own department (enforced per-route below, not just here) — a `user` role
// never reaches these routes at all.
const adminOnly = (req, res, next) => {
  if (!isAdminLike(req.user.role)) return res.status(403).json({ error: 'Admin access required.' });
  next();
};

const VALID_ROLES = ['super_admin', 'dept_admin', 'user'];
const AVATAR_COLORS = ['#6366f1', '#8b5cf6', '#ec4899', '#f59e0b', '#10b981', '#3b82f6', '#ef4444', '#14b8a6'];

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
  if (rows[0].role === 'super_admin' || rows[0].role === 'dept_admin') {
    res.status(403).json({ error: 'Dept admins cannot modify admin accounts.' });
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
  const { email, full_name, role, department_id, category_id } = req.body;
  if (!email || !full_name || !role) {
    return res.status(400).json({ error: 'Email, full name, and role are required.' });
  }
  if (!VALID_ROLES.includes(role)) {
    return res.status(400).json({ error: 'Invalid role.' });
  }

  let finalDepartmentId = department_id ? parseInt(department_id, 10) : null;
  let finalCategoryId = category_id ? parseInt(category_id, 10) : null;

  if (req.user.role === 'dept_admin') {
    if (role !== 'user') {
      return res.status(403).json({ error: 'Dept admins can only create users with the "user" role.' });
    }
    finalDepartmentId = req.user.departmentId;
    if (!finalCategoryId) {
      return res.status(400).json({ error: 'A service (category) is required.' });
    }
    const { rows: catRows } = await db.query(
      'SELECT id FROM categories WHERE id = $1 AND department_id = $2 AND is_active = TRUE',
      [finalCategoryId, finalDepartmentId]
    );
    if (catRows.length === 0) {
      return res.status(400).json({ error: 'That service does not belong to your department, or is inactive.' });
    }
  } else {
    // super_admin
    if (role === 'dept_admin' && !finalDepartmentId) {
      return res.status(400).json({ error: 'A department is required for dept_admin users.' });
    }
    if (role === 'user') {
      if (!finalDepartmentId || !finalCategoryId) {
        return res.status(400).json({ error: 'Department and service are required for user-role accounts.' });
      }
      const { rows: catRows } = await db.query(
        'SELECT id FROM categories WHERE id = $1 AND department_id = $2 AND is_active = TRUE',
        [finalCategoryId, finalDepartmentId]
      );
      if (catRows.length === 0) {
        return res.status(400).json({ error: 'That service does not belong to the selected department, or is inactive.' });
      }
    }
    if (role === 'super_admin') {
      finalDepartmentId = null;
      finalCategoryId = null;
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

    // M6: Plan limit enforcement for user seats
    const tenantId = req.user?.tenantId || req.tenant?.id;
    const planCheckClient = await db.connect();
    try {
      await planCheckClient.query('BEGIN');
      await assertWithinPlan(planCheckClient, tenantId, 'user', 1);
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

    // D-03: Generate secure 32-byte invitation token and temporary unguessable password
    const rawInviteToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawInviteToken).digest('hex');
    const placeholderPassword = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);
    const avatar_color = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];

    const { rows } = await db.query(
      `INSERT INTO users (
         username, email, password, full_name, role, avatar_color, is_active,
         department_id, category_id, invitation_token_hash, invitation_expires_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, TRUE, $7, $8, $9, CURRENT_TIMESTAMP + INTERVAL '72 hours')
       RETURNING id, username, email, full_name, role, avatar_color, is_active, department_id, category_id`,
      [username, normalizedEmail, placeholderPassword, full_name.trim(), role, avatar_color, finalDepartmentId, finalCategoryId, tokenHash]
    );

    const newUser = rows[0];

    // M6: Increment user usage counter
    incrementUsage(tenantId, 'user', 1).catch(e => console.error('[incrementUsage user]', e));

    await db.query(
      `INSERT INTO activity_logs (user_id, action, entity_type, details) VALUES ($1, 'create', 'user', $2)`,
      [req.user.id, `Admin added new user: ${email} (${role})`]
    );

    await logAudit(req, {
      action: 'user.created',
      targetType: 'user',
      targetId: newUser.id,
      after: { email: newUser.email, role: newUser.role, fullName: newUser.full_name }
    });

    // Send invitation email with set-password link
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
    const inviteUrl = `${frontendUrl}/set-password?token=${rawInviteToken}`;

    try {
      const { sendEmail } = await import('../services/emailService.js');
      const emailResult = await sendEmail({
        to: normalizedEmail,
        subject: 'Welcome to RMT — Set Your Account Password',
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; color: #333;">
            <h2 style="color: #4f46e5;">Welcome to RMT</h2>
            <p>Hello ${full_name.trim()},</p>
            <p>An account has been created for you on the Renewal Management Tracker (RMT) with role <strong>${role}</strong>.</p>
            <p>Please click the button below to set your account password. This link is valid for 72 hours.</p>
            <div style="margin: 30px 0;">
              <a href="${inviteUrl}" style="background-color: #4f46e5; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">Set Your Password</a>
            </div>
            <p style="color: #666; font-size: 13px;">Or copy and paste this link in your browser:<br/><a href="${inviteUrl}">${inviteUrl}</a></p>
            <p style="color: #999; font-size: 12px; margin-top: 30px;">If you did not expect this invitation, please ignore this email.</p>
          </div>
        `,
      });

      const recipientType = role === 'user' ? 'sales' : 'admin';
      await db.query(`
        INSERT INTO email_logs (recipient_email, recipient_type, email_type, subject, status, error_message)
        VALUES ($1, $2, 'account_invitation', 'Welcome to RMT — Set Your Account Password', $3, $4)
      `, [normalizedEmail, recipientType, emailResult.success ? 'sent' : 'failed', emailResult.error || null]);
    } catch (mailErr) {
      console.warn(`[User Invitation] Could not send invite email to ${normalizedEmail} (non-blocking):`, mailErr.message);
      console.log(`[User Invitation Link] For ${normalizedEmail}: ${inviteUrl}`);
    }

    res.status(201).json(newUser);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A user with this email already exists.' });
    }
    console.error('[Admin Users POST]', err);
    res.status(500).json({ error: 'Failed to create user.' });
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
  if (!(await assertDeptAdminScope(req, res, req.params.id))) return;

  try {
    // Last super admin guard
    const { rows: targetUser } = await db.query('SELECT role, is_active FROM users WHERE id = $1', [req.params.id]);
    if (targetUser.length === 0) return res.status(404).json({ error: 'User not found.' });

    if (targetUser[0].role === 'super_admin' && role !== 'super_admin') {
      const { rows: saCount } = await db.query("SELECT COUNT(*) as count FROM users WHERE role = 'super_admin' AND is_active = TRUE");
      if (parseInt(saCount[0].count, 10) <= 1) {
        return res.status(400).json({ error: 'Cannot demote the last remaining super_admin.' });
      }
    }

    const { rows } = await db.query(
      `UPDATE users SET role = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2
       RETURNING id, email, full_name, role`,
      [role, req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'User not found.' });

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

export default router;
