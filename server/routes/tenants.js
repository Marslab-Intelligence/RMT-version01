import express from 'express';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';
import { authorize, CAPABILITIES } from '../auth/permissions.js';
import { logAudit } from '../utils/auditLogger.js';

const router = express.Router();

/**
 * GET /api/tenants/settings
 * Returns tenant settings including visibility, cost viewing, and required renewal fields.
 */
router.get('/settings', authenticateToken, async (req, res) => {
  try {
    const tenantId = req.user?.tenantId || req.tenant?.id;
    const { rows } = await db.query(
      `SELECT id, slug, company_name, legal_name, country, timezone, currency, id_prefix,
              user_visibility, allow_user_view_cost, required_renewal_fields, status, created_at
       FROM tenants WHERE id = $1`,
      [tenantId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Tenant not found.' });
    }

    res.json(rows[0]);
  } catch (err) {
    console.error('[Tenant Settings GET]', err);
    res.status(500).json({ error: 'Failed to fetch tenant settings.' });
  }
});

/**
 * PATCH /api/tenants/settings
 * Updates tenant settings (Requires super_admin role / MANAGE_TENANT_SETTINGS capability).
 */
router.patch('/settings', authenticateToken, authorize(CAPABILITIES.MANAGE_TENANT_SETTINGS), async (req, res) => {
  try {
    const tenantId = req.user?.tenantId || req.tenant?.id;
    const { user_visibility, allow_user_view_cost, required_renewal_fields, company_name, timezone, currency } = req.body;

    const fields = [];
    const params = [];

    if (user_visibility !== undefined) {
      if (!['service', 'department', 'assigned_only'].includes(user_visibility)) {
        return res.status(400).json({ error: 'Invalid user_visibility setting. Must be service, department, or assigned_only.' });
      }
      params.push(user_visibility);
      fields.push(`user_visibility = $${params.length}`);
    }

    if (allow_user_view_cost !== undefined) {
      params.push(Boolean(allow_user_view_cost));
      fields.push(`allow_user_view_cost = $${params.length}`);
    }

    if (required_renewal_fields !== undefined) {
      if (!Array.isArray(required_renewal_fields) || required_renewal_fields.length === 0) {
        return res.status(400).json({ error: 'required_renewal_fields must be a non-empty array of field names.' });
      }
      params.push(JSON.stringify(required_renewal_fields));
      fields.push(`required_renewal_fields = $${params.length}`);
    }

    if (typeof company_name === 'string' && company_name.trim()) {
      params.push(company_name.trim());
      fields.push(`company_name = $${params.length}`);
    }

    if (typeof timezone === 'string' && timezone.trim()) {
      params.push(timezone.trim());
      fields.push(`timezone = $${params.length}`);
    }

    if (typeof currency === 'string' && currency.trim()) {
      params.push(currency.trim());
      fields.push(`currency = $${params.length}`);
    }

    if (fields.length === 0) {
      return res.status(400).json({ error: 'No valid settings fields provided for update.' });
    }

    params.push(tenantId);
    const { rows } = await db.query(
      `UPDATE tenants
       SET ${fields.join(', ')}, updated_at = CURRENT_TIMESTAMP
       WHERE id = $${params.length}
       RETURNING id, slug, company_name, user_visibility, allow_user_view_cost, required_renewal_fields, timezone, currency`,
      params
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: 'Tenant not found.' });
    }

    // Keep active req.tenant in sync
    if (req.tenant) {
      Object.assign(req.tenant, rows[0]);
    }

    await logAudit(req, {
      action: 'tenant.settings_updated',
      targetType: 'tenant',
      targetId: tenantId,
      after: rows[0],
    });

    res.json(rows[0]);
  } catch (err) {
    console.error('[Tenant Settings PATCH]', err);
    res.status(500).json({ error: 'Failed to update tenant settings.' });
  }
});

/**
 * GET /api/tenants/checklist
 * Evaluates mandatory profiles checklist for go-live readiness (Section 4.3).
 * A tenant needs at least one active CEO, super admin, dept admin, and user with dept & service.
 */
router.get('/checklist', authenticateToken, async (req, res) => {
  try {
    const tenantId = req.user?.tenantId || req.tenant?.id;

    const [ceoCountRes, saCountRes, daCountRes, userCountRes, deptCountRes, catCountRes] = await Promise.all([
      db.query(`SELECT COUNT(*)::int as count FROM users WHERE role = 'ceo' AND is_active = TRUE AND tenant_id = $1`, [tenantId]),
      db.query(`SELECT COUNT(*)::int as count FROM users WHERE role = 'super_admin' AND is_active = TRUE AND tenant_id = $1`, [tenantId]),
      db.query(`SELECT COUNT(*)::int as count FROM users WHERE role = 'dept_admin' AND is_active = TRUE AND tenant_id = $1`, [tenantId]),
      db.query(`SELECT COUNT(*)::int as count FROM users WHERE role = 'user' AND is_active = TRUE AND department_id IS NOT NULL AND category_id IS NOT NULL AND tenant_id = $1`, [tenantId]),
      db.query(`SELECT COUNT(*)::int as count FROM departments WHERE is_active = TRUE AND tenant_id = $1`, [tenantId]),
      db.query(`SELECT COUNT(*)::int as count FROM categories WHERE is_active = TRUE AND tenant_id = $1`, [tenantId]),
    ]);

    const has_ceo = ceoCountRes.rows[0].count > 0;
    const has_super_admin = saCountRes.rows[0].count > 0;
    const has_dept_admin = daCountRes.rows[0].count > 0;
    const has_user = userCountRes.rows[0].count > 0;
    const has_department = deptCountRes.rows[0].count > 0;
    const has_service = catCountRes.rows[0].count > 0;

    const missing_requirements = [];
    if (!has_super_admin) missing_requirements.push('At least one active Super Admin profile is required.');
    if (!has_ceo) missing_requirements.push('At least one active CEO profile is required.');
    if (!has_dept_admin) missing_requirements.push('At least one active Department Admin profile is required.');
    if (!has_user) missing_requirements.push('At least one active User profile with an assigned department and service is required.');
    if (!has_department) missing_requirements.push('At least one active Department is required.');
    if (!has_service) missing_requirements.push('At least one active Service (category) is required.');

    const can_go_live = missing_requirements.length === 0;

    res.json({
      tenantId,
      can_go_live,
      checklist: {
        has_super_admin,
        has_ceo,
        has_dept_admin,
        has_user,
        has_department,
        has_service,
      },
      counts: {
        super_admins: saCountRes.rows[0].count,
        ceos: ceoCountRes.rows[0].count,
        dept_admins: daCountRes.rows[0].count,
        users: userCountRes.rows[0].count,
        departments: deptCountRes.rows[0].count,
        services: catCountRes.rows[0].count,
      },
      missing_requirements,
    });
  } catch (err) {
    console.error('[Tenant Checklist GET]', err);
    res.status(500).json({ error: 'Failed to evaluate go-live checklist.' });
  }
});

// ─── 7-Day Cooling-Off Data Deletion (DPDP Act Compliance) ───────────────────

import { TenantDeletionService } from '../services/tenantDeletionService.js';

router.post('/delete-request', authenticateToken, async (req, res) => {
  try {
    const tenantId = req.user?.tenantId || req.tenant?.id;
    const { password, reason } = req.body;
    if (!password) {
      return res.status(400).json({ error: 'Password required for step-up authentication' });
    }

    const result = await TenantDeletionService.requestDeletion(tenantId, req.user.id, password, reason);
    res.status(200).json(result);
  } catch (err) {
    if (err.code === 'STEP_UP_FAILED') {
      return res.status(401).json({ error: err.message, code: 'STEP_UP_FAILED' });
    }
    res.status(400).json({ error: err.message });
  }
});

router.post('/cancel-deletion', authenticateToken, async (req, res) => {
  try {
    const tenantId = req.user?.tenantId || req.tenant?.id;
    const result = await TenantDeletionService.cancelDeletion(tenantId, req.user.id);
    res.status(200).json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/deletion-status', authenticateToken, async (req, res) => {
  try {
    const tenantId = req.user?.tenantId || req.tenant?.id;
    const { rows } = await db.query(
      `SELECT * FROM marslab_schema.tenant_deletion_requests 
       WHERE tenant_id = $1 
       ORDER BY requested_at DESC LIMIT 1`,
      [tenantId]
    );
    res.json(rows[0] || { status: 'none' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;

