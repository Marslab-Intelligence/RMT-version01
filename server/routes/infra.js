/**
 * infra.js — read-only API for the "Infra Manager" profile.
 *
 * The Infra Manager sees renewal FACTS only — RMT-ID, client, renewal date, quantity, service, vendor and a
 * three-state status — for the departments the Super Admin ticked. Nothing commercial (values, costs, profit,
 * pricing, invoices) is ever selected here: every query names its columns explicitly.
 * Every handler is GET-only, scoped to the tenant AND to the caller's allowed departments.
 */
import { Router } from 'express';
import db from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';

const router = Router();
router.use(authenticateToken, requireRole('infra_manager'));

// Status shown to the Infra Manager: renewed / yet to renew / cancelled.
const RENEWED = `(r.status = 'Renewed' OR r.renewal_confirmation = 'renewed')`;
const CANCELLED = `(r.status = 'Cancelled' OR r.renewal_confirmation IN ('cancelled', 'lost', 'service_discontinued'))`;
const STATUS_KEY = `CASE WHEN ${RENEWED} THEN 'renewed' WHEN ${CANCELLED} THEN 'cancelled' ELSE 'yet_to_renew' END`;
const STATUS_FILTERS = new Set(['renewed', 'yet_to_renew', 'cancelled']);

const allowedDepartments = (req) => (req.user.infraDepartmentIds || []).map(Number).filter(Number.isInteger);

// GET /api/infra/dashboard — counts only
router.get('/dashboard', async (req, res) => {
  const deptIds = allowedDepartments(req);
  try {
    // Colour = position among ALL active departments (id order), so the Super Admin's picker and this
    // screen always agree on which colour belongs to which department.
    const { rows: allDepts } = await db.query(
      `SELECT id FROM departments WHERE tenant_id = $1 AND is_active = TRUE ORDER BY id`, [req.user.tenantId]);
    const colorIndex = new Map(allDepts.map((d, i) => [d.id, i]));
    const { rows: deptRows } = await db.query(
      `SELECT d.id, d.name FROM departments d
        WHERE d.tenant_id = $1 AND d.id = ANY($2) AND d.is_active = TRUE ORDER BY d.name`,
      [req.user.tenantId, deptIds]
    );
    const departments = deptRows.map((d) => ({ ...d, colorIndex: colorIndex.get(d.id) ?? 0 }));
    const { rows } = await db.query(
      `SELECT r.department_id,
              COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE ${STATUS_KEY} = 'renewed')::int AS renewed,
              COUNT(*) FILTER (WHERE ${STATUS_KEY} = 'yet_to_renew')::int AS yet_to_renew,
              COUNT(*) FILTER (WHERE ${STATUS_KEY} = 'cancelled')::int AS cancelled,
              COUNT(*) FILTER (WHERE ${STATUS_KEY} = 'yet_to_renew'
                               AND r.renewal_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 30)::int AS due_in_30_days,
              COUNT(*) FILTER (WHERE ${STATUS_KEY} = 'yet_to_renew' AND r.renewal_date < CURRENT_DATE)::int AS overdue
         FROM renewals r
        WHERE r.tenant_id = $1 AND r.is_deleted = FALSE AND r.department_id = ANY($2)
        GROUP BY r.department_id`,
      [req.user.tenantId, deptIds]
    );
    const byDept = new Map(rows.map((r) => [r.department_id, r]));
    const empty = { total: 0, renewed: 0, yet_to_renew: 0, cancelled: 0, due_in_30_days: 0, overdue: 0 };
    const perDepartment = departments.map((d) => ({ id: d.id, name: d.name, colorIndex: d.colorIndex, ...empty, ...(byDept.get(d.id) || {}), department_id: undefined }));
    const totals = perDepartment.reduce((a, d) => {
      for (const k of Object.keys(empty)) a[k] += d[k];
      return a;
    }, { ...empty });
    res.json({ totals, departments: perDepartment });
  } catch (err) {
    console.error('[infra/dashboard]', err);
    res.status(500).json({ error: 'Failed to load the dashboard.' });
  }
});

// GET /api/infra/renewals?department=&status=&search=&page=&limit=
router.get('/renewals', async (req, res) => {
  const deptIds = allowedDepartments(req);
  const { department, status, search } = req.query;
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 100));

  let scope = deptIds;
  if (department && department !== 'all') {
    const wanted = parseInt(department, 10);
    if (!deptIds.includes(wanted)) return res.status(403).json({ error: 'You do not have access to that department.' });
    scope = [wanted];
  }

  const params = [req.user.tenantId, scope];
  let where = `r.tenant_id = $1 AND r.is_deleted = FALSE AND r.department_id = ANY($2)`;
  if (status && STATUS_FILTERS.has(status)) where += ` AND ${STATUS_KEY} = '${status}'`;
  if (search && String(search).trim()) {
    params.push(`%${String(search).trim()}%`);
    where += ` AND (r.unique_id ILIKE $${params.length} OR r.client_name ILIKE $${params.length}
                    OR r.service ILIKE $${params.length} OR r.vendor ILIKE $${params.length})`;
  }
  try {
    const { rows: [{ count }] } = await db.query(`SELECT COUNT(*)::int AS count FROM renewals r WHERE ${where}`, params);
    const { rows } = await db.query(
      `SELECT r.id, r.unique_id, r.client_name, r.renewal_date, r.quantity, r.service, r.vendor,
              r.department_id, d.name AS department_name, ${STATUS_KEY} AS status
         FROM renewals r
         LEFT JOIN departments d ON d.id = r.department_id
        WHERE ${where}
        ORDER BY r.renewal_date ASC NULLS LAST, r.id ASC
        LIMIT ${limit} OFFSET ${(page - 1) * limit}`,
      params
    );
    res.json({ data: rows, total: count, page, limit });
  } catch (err) {
    console.error('[infra/renewals]', err);
    res.status(500).json({ error: 'Failed to load renewals.' });
  }
});

// GET /api/infra/renewals/:id/client — who the client is and how to reach them (no commercial data)
router.get('/renewals/:id/client', async (req, res) => {
  const deptIds = allowedDepartments(req);
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid renewal.' });
  try {
    const { rows } = await db.query(
      `SELECT r.unique_id, r.client_name, r.contact_person, r.contact_number, r.client_email, r.client_address,
              r.entity, r.reference_id, d.name AS department_name
         FROM renewals r LEFT JOIN departments d ON d.id = r.department_id
        WHERE r.id = $1 AND r.tenant_id = $2 AND r.is_deleted = FALSE AND r.department_id = ANY($3)`,
      [id, req.user.tenantId, deptIds]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Client not found.' });
    const c = rows[0];
    res.json({
      renewalId: c.unique_id,
      name: c.client_name,
      contactPerson: c.contact_person || null,
      phone: c.contact_number || null,
      email: c.client_email || null,
      address: c.client_address || null,
      entity: c.entity || null,
      reference: c.reference_id || null,
      department: c.department_name || null,
    });
  } catch (err) {
    console.error('[infra/client]', err);
    res.status(500).json({ error: 'Failed to load client details.' });
  }
});

export default router;
