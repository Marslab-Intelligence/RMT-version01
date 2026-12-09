import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import crypto from 'crypto';
import db from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { sendCliqNotification } from '../services/cliqService.js';
import { sendEmail } from '../services/emailService.js';
import { renewalExpiredAdminEmail } from '../templates/emailTemplates.js';
import jwt from 'jsonwebtoken';
import { registerClient, broadcastEvent, createRealtimeTicket } from '../services/realtime.js';
import { assertRecordVisible, fetchAndCheckScope, filterIdsByScope, buildScopeClause, isAdminLike } from '../utils/scope.js';
import { sanitizeRenewalForUser, sanitizeRenewalsList } from '../auth/permissions.js';
import { intelligenceCache } from '../services/intelligence/intelligenceCache.js';
import { computeRenewalFinancials, normalizePlanPeriod } from '../utils/financials.js';
import { getNextRenewalId, getNextRenewalIdsBatch } from '../utils/idGenerator.js';
import { verifyOptOutToken } from '../utils/optOutToken.js';
import { assertWithinPlan, incrementUsage } from '../services/planService.js';
import { createZip } from '../utils/zipHelper.js';
import { scheduleRecompute } from '../services/renewalIntel/service.js';

// SECURITY: Escape HTML entities to prevent XSS in user-generated content
function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

// Friendly display label for a role, used in activity-log/notification/Cliq
// text — avoids "Dept_admin"/"Super_admin" showing up verbatim to a human.
const ROLE_DISPLAY_LABELS = { super_admin: 'Super Admin', dept_admin: 'Dept Admin', user: 'User' };
function roleDisplayLabel(role) {
  return ROLE_DISPLAY_LABELS[role] || 'User';
}

// RBAC v2: thin wrappers kept under their original names so the ~15 call
// sites below didn't need touching — the actual department/category-aware
// logic now lives in server/utils/scope.js (shared with dashboard.js,
// adminUsers.js, and the AI agent tools) since the same visibility rule
// applies everywhere, not just here.
function assertRenewalOwnership(renewal, req, res) {
  return assertRecordVisible(renewal, req.user, res);
}

async function fetchAndCheckOwnership(id, req, res) {
  return fetchAndCheckScope(db, id, req.user, res);
}

async function filterIdsByOwnership(ids, req) {
  return filterIdsByScope(db, ids, req.user);
}

/**
 * Resolves the department_id/category_id a NEW renewal should be created
 * under, based on the creator's role — never trusts a client-supplied
 * department/category outside what the creator is actually scoped to:
 *   - 'user': forced to their own department; they choose/add the service
 *     (category_id in the body) which must belong to that department.
 *   - 'dept_admin': forced to their own department; category_id must be
 *     supplied in the body and must actually belong to that department.
 *   - 'super_admin': both must be supplied in the body; category_id is
 *     validated against the given department_id.
 * Returns { department_id, category_id } on success, or null after already
 * sending a 400 response.
 */
async function resolveScopeForCreate(req, res, bodyDepartmentId, bodyCategoryId) {
  const user = req.user;
  let department_id = (user.role === 'dept_admin' || user.role === 'user') ? user.departmentId : parseInt(bodyDepartmentId, 10);
  const category_id = parseInt(bodyCategoryId, 10);

  if (!department_id || !category_id) {
    res.status(400).json({ error: 'Department and Service (category) are required.' });
    return null;
  }

  const { rows } = await db.query(
    'SELECT id FROM categories WHERE id = $1 AND department_id = $2 AND is_active = TRUE',
    [category_id, department_id]
  );
  if (rows.length === 0) {
    res.status(400).json({ error: 'That service does not belong to the selected department, or is inactive.' });
    return null;
  }
  return { department_id, category_id };
}

const router = Router();

// Automatically invalidate intelligence cache on mutations
router.use((req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        intelligenceCache.invalidate();
        scheduleRecompute(req.user?.tenantId || req.tenant?.id);
      }
    });
  }
  next();
});

// Issue a 60-second one-time ticket for SSE connection (avoids JWT in query params)
router.post('/events/ticket', authenticateToken, (req, res) => {
  const ticket = createRealtimeTicket(req.user);
  res.json({ ticket });
});

// Real-time Event Stream for live UI updates
router.get('/events', registerClient);

const getEmailFlags = (renewalDate) => {
  if (!renewalDate) {
    return {
      day_30_sent: 'No', day_20_sent: 'No', day_15_sent: 'No',
      day_10_sent: 'No', day_5_sent: 'No', day_3_sent: 'No', day_0_sent: 'No',
      sales_15_sent: 'No', sales_5_sent: 'No', sales_3_sent: 'No',
    };
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const rDate = new Date(renewalDate);
  rDate.setHours(0, 0, 0, 0);
  const diff = rDate.getTime() - today.getTime();
  const daysLeft = Math.ceil(diff / (1000 * 60 * 60 * 24));

  return {
    day_30_sent: daysLeft < 30 ? 'Yes' : 'No',
    day_20_sent: daysLeft < 20 ? 'Yes' : 'No',
    day_15_sent: daysLeft < 15 ? 'Yes' : 'No',
    day_10_sent: daysLeft < 10 ? 'Yes' : 'No',
    day_5_sent:  daysLeft < 5  ? 'Yes' : 'No',
    day_3_sent:  daysLeft < 3  ? 'Yes' : 'No',
    day_0_sent:  daysLeft < 0  ? 'Yes' : 'No',
    sales_15_sent: daysLeft < 15 ? 'Yes' : 'No',
    sales_5_sent:  daysLeft < 5  ? 'Yes' : 'No',
    sales_3_sent:  daysLeft < 3  ? 'Yes' : 'No',
  };
};

const notifyAdminAndSales = async (title, message, type = 'info', link = null) => {
  try {
    await db.query(`
      INSERT INTO notifications (role, title, message, type, link)
      VALUES ('admin', $1, $2, $3, $4)
    `, [title, message, type, link]);
    await db.query(`
      INSERT INTO notifications (role, title, message, type, link)
      VALUES ('sales', $1, $2, $3, $4)
    `, [title, message, type, link]);
  } catch (err) {
    console.error('Error creating notifications:', err);
  }
};

// Smart client autocomplete and intelligence suggestions for renewal creation
router.get('/client-suggestions', authenticateToken, async (req, res) => {
  try {
    const scope = buildScopeClause(req.user, 1, 'r', req.tenant);
    const params = [...scope.params];
    const q = String(req.query.q || '').trim();
    let qClause = '';
    let qClientClause = '';
    if (q) {
      params.push(`%${q.toLowerCase()}%`);
      qClause = ` AND LOWER(r.client_name) LIKE $${params.length}`;
      qClientClause = ` AND LOWER(c.name) LIKE $${params.length}`;
    }

    const query = `
      WITH renewal_clients AS (
        SELECT 
          TRIM(r.client_name) AS client_name,
          LOWER(TRIM(r.client_name)) AS norm_name,
          COALESCE(MAX(NULLIF(r.client_email, '')), '') AS client_email,
          COALESCE(MAX(NULLIF(r.sales_email, '')), '') AS sales_email,
          COALESCE(MAX(NULLIF(r.contact_number, '')), '') AS contact_number,
          COALESCE(MAX(NULLIF(r.contact_person, '')), '') AS contact_person,
          COALESCE(MAX(NULLIF(r.client_address, '')), '') AS client_address,
          COALESCE(MAX(NULLIF(r.owner, '')), '') AS owner,
          (ARRAY_AGG(r.department_id ORDER BY r.renewal_date DESC NULLS LAST, r.id DESC) FILTER (WHERE r.department_id IS NOT NULL))[1] AS department_id,
          (ARRAY_AGG(r.category_id ORDER BY r.renewal_date DESC NULLS LAST, r.id DESC) FILTER (WHERE r.category_id IS NOT NULL))[1] AS category_id,
          (ARRAY_AGG(r.service ORDER BY r.renewal_date DESC NULLS LAST, r.id DESC) FILTER (WHERE r.service IS NOT NULL))[1] AS service,
          (ARRAY_AGG(r.plan_period ORDER BY r.renewal_date DESC NULLS LAST, r.id DESC) FILTER (WHERE r.plan_period IS NOT NULL))[1] AS plan_period,
          COUNT(r.id)::int AS total_renewals,
          COUNT(r.id) FILTER (WHERE r.renewal_confirmation NOT IN ('renewed','lost','cancelled','service_discontinued'))::int AS active_renewals,
          COALESCE(SUM(r.value), 0)::float AS total_value,
          MAX(r.renewal_date) AS latest_renewal_date,
          COALESCE(
            JSON_AGG(
              JSON_BUILD_OBJECT(
                'service', r.service,
                'renewal_date', r.renewal_date,
                'status', r.renewal_confirmation,
                'value', r.value
              ) ORDER BY r.renewal_date DESC NULLS LAST
            ) FILTER (WHERE r.renewal_confirmation NOT IN ('renewed','lost','cancelled','service_discontinued')),
            '[]'::json
          ) AS active_contracts
        FROM renewals r
        WHERE (r.is_deleted IS NULL OR r.is_deleted = false)
          AND r.client_name IS NOT NULL AND TRIM(r.client_name) != ''
          ${scope.clause}
          ${qClause}
        GROUP BY LOWER(TRIM(r.client_name)), TRIM(r.client_name)
      ),
      master_clients AS (
        SELECT 
          TRIM(c.name) AS client_name,
          LOWER(TRIM(c.name)) AS norm_name,
          COALESCE(c.email, '') AS client_email,
          '' AS sales_email,
          COALESCE(c.phone, '') AS contact_number,
          '' AS contact_person,
          COALESCE(c.address, '') AS client_address,
          COALESCE(c.account_owner, '') AS owner,
          NULL::int AS department_id,
          NULL::int AS category_id,
          '' AS service,
          'yearly_plan' AS plan_period,
          0 AS total_renewals,
          0 AS active_renewals,
          0::float AS total_value,
          NULL::date AS latest_renewal_date,
          '[]'::json AS active_contracts
        FROM clients c
        WHERE c.tenant_id = $1
          ${qClientClause}
          AND NOT EXISTS (
            SELECT 1 FROM renewal_clients rc WHERE rc.norm_name = LOWER(TRIM(c.name))
          )
      )
      SELECT * FROM (
        SELECT * FROM renewal_clients
        UNION ALL
        SELECT * FROM master_clients
      ) all_clients
      ORDER BY active_renewals DESC, total_renewals DESC, client_name ASC
      LIMIT 150;
    `;

    const { rows } = await db.query(query, params);
    res.json({ clients: rows });
  } catch (err) {
    console.error('Error fetching client suggestions:', err);
    res.status(500).json({ error: 'Failed to fetch client suggestions' });
  }
});

// Get all renewals
router.get('/', authenticateToken, async (req, res) => {
  try {
    // PERF: this used to run two unscoped, whole-table UPDATEs (auto-flip
    // renewal_confirmation pending<->renewed) on EVERY load of this list —
    // the single most-hit endpoint in the app, also re-fired on every
    // debounced search keystroke from the frontend. A full-table UPDATE scan
    // twice per list load, with real risk of row-lock contention when
    // multiple users load the list at once. Identical logic already runs
    // every 15 minutes in server/services/scheduler.js's processRenewals() —
    // removed here as pure redundancy, not a behavior change.

    const { search, status, sort, order, page = 1, limit = 50, dateRange, valueRange, renewalConfirmation, clientName, serviceName, vendor, invoiceStatus, paymentStatus, quotesSent, pendingFollowup } = req.query;
    let query = 'SELECT * FROM renewals WHERE 1=1';
    const params = [];
    let paramIndex = 1;

    if (search && search.trim() !== '') {
      const cleanSearch = search.trim();
      const normSearch = cleanSearch.toLowerCase().replace(/[^a-z0-9]/g, '');
      const s = `%${cleanSearch}%`;
      const sNorm = `%${normSearch}%`;

      const pS = paramIndex++;
      const pNorm = paramIndex++;

      query += ` AND (
        client_name ILIKE $${pS} OR 
        service ILIKE $${pS} OR 
        product ILIKE $${pS} OR 
        vendor ILIKE $${pS} OR 
        owner ILIKE $${pS} OR 
        unique_id ILIKE $${pS} OR 
        client_email ILIKE $${pS} OR 
        sales_email ILIKE $${pS} OR 
        quotation_number ILIKE $${pS} OR 
        invoice_number ILIKE $${pS} OR 
        reference_id ILIKE $${pS} OR 
        description ILIKE $${pS} OR 
        entity ILIKE $${pS} OR
        REPLACE(REPLACE(LOWER(client_name), ' ', ''), '-', '') LIKE $${pNorm} OR
        REPLACE(REPLACE(LOWER(product), ' ', ''), '-', '') LIKE $${pNorm} OR
        REPLACE(REPLACE(LOWER(service), ' ', ''), '-', '') LIKE $${pNorm} OR
        REPLACE(REPLACE(LOWER(vendor), ' ', ''), '-', '') LIKE $${pNorm}
      )`;
      params.push(s, sNorm);
    }

    if (clientName && clientName !== 'all' && clientName.trim() !== '') {
      const clients = clientName.split(',').map(c => c.trim()).filter(Boolean);
      if (clients.length === 1) {
        query += ` AND client_name ILIKE $${paramIndex++}`;
        params.push(`%${clients[0]}%`);
      } else if (clients.length > 1) {
        const clientConds = clients.map(c => {
          params.push(`%${c}%`);
          return `client_name ILIKE $${paramIndex++}`;
        });
        query += ` AND (${clientConds.join(' OR ')})`;
      }
    }

    if (serviceName && serviceName !== 'all' && serviceName.trim() !== '') {
      const services = serviceName.split(',').map(s => s.trim()).filter(Boolean);
      if (services.length === 1) {
        query += ` AND service ILIKE $${paramIndex++}`;
        params.push(`%${services[0]}%`);
      } else if (services.length > 1) {
        const serviceConditions = services.map(s => {
          params.push(`%${s}%`);
          return `service ILIKE $${paramIndex++}`;
        });
        query += ` AND (${serviceConditions.join(' OR ')})`;
      }
    }

    if (vendor && vendor !== 'all' && vendor.trim() !== '') {
      const vendors = vendor.split(',').map(v => v.trim().toLowerCase()).filter(Boolean);
      if (vendors.length > 0) {
        query += ` AND LOWER(TRIM(vendor)) = ANY($${paramIndex++})`;
        params.push(vendors);
      }
    }

    if (status && status !== 'all' && status.trim() !== '') {
      const statuses = status.split(',').map(s => s.trim()).filter(Boolean);
      if (statuses.length > 0) {
        const statusConds = statuses.map(st => {
          if (st === 'Renewed') {
            return `(status = 'Renewed' OR renewal_confirmation = 'renewed')`;
          } else if (st === 'Active') {
            return `(status = 'Active' AND (renewal_confirmation IS NULL OR renewal_confirmation != 'renewed'))`;
          } else {
            params.push(st);
            return `status = $${paramIndex++}`;
          }
        });
        query += ` AND (${statusConds.join(' OR ')})`;
      }
    }

    if (renewalConfirmation && renewalConfirmation !== 'all' && renewalConfirmation.trim() !== '') {
      const confirmations = renewalConfirmation.split(',').map(c => c.trim()).filter(Boolean);
      if (confirmations.length > 0) {
        const confConds = confirmations.map(c => {
          if (c === 'pending') {
            return `(renewal_confirmation = 'pending' OR renewal_confirmation IS NULL)`;
          } else if (c === 'cancelled') {
            return `renewal_confirmation IN ('cancelled', 'lost', 'service_discontinued')`;
          } else {
            params.push(c);
            return `renewal_confirmation = $${paramIndex++}`;
          }
        });
        query += ` AND (${confConds.join(' OR ')})`;
      }
    }

    if (invoiceStatus && invoiceStatus !== 'all' && invoiceStatus.trim() !== '') {
      const invTokens = invoiceStatus.split(',').map(i => i.trim()).filter(Boolean);
      if (invTokens.length > 0) {
        const invConds = invTokens.map(t => {
          if (t === 'Sent') {
            return `(invoice_status = 'Sent' OR (invoice_number IS NOT NULL AND invoice_number != ''))`;
          } else {
            return `(invoice_status = 'Not' OR invoice_status IS NULL OR invoice_number IS NULL OR invoice_number = '')`;
          }
        });
        query += ` AND (${invConds.join(' OR ')})`;
      }
    }

    if (paymentStatus && paymentStatus !== 'all' && paymentStatus.trim() !== '') {
      const payTokens = paymentStatus.split(',').map(p => p.trim()).filter(Boolean);
      if (payTokens.length > 0) {
        const payConds = payTokens.map(t => {
          if (t === 'Yes') {
            params.push('Yes');
            return `payment_status = $${paramIndex++}`;
          } else {
            return `(payment_status = 'No' OR payment_status IS NULL)`;
          }
        });
        query += ` AND (${payConds.join(' OR ')})`;
      }
    }

    if (quotesSent === 'true') {
      query += ` AND (invoice_status = 'Sent' OR (invoice_number IS NOT NULL AND invoice_number != ''))`;
    }

    if (pendingFollowup === 'true') {
      query += ` AND follow_up_status != 'Completed' AND status IN ('Active','Pending Renewal') AND (renewal_confirmation IS NULL OR renewal_confirmation != 'renewed')`;
    }

    // Date range filter (supports multi-select comma-separated date range tokens)
    if (dateRange && dateRange !== 'all' && dateRange.trim() !== '') {
      const rawTokens = dateRange.split(/[,_]+/).map(d => d.trim()).filter(Boolean);
      const dateConds = [];
      const now = new Date();
      now.setHours(0, 0, 0, 0);
      const today = now.toISOString().split('T')[0];

      for (const token of rawTokens) {
        if (token === 'm') continue;
        if (token === 'expired') {
          dateConds.push(`renewal_date < $${paramIndex++}`);
          params.push(today);
        } else if (token === 'today') {
          dateConds.push(`renewal_date = $${paramIndex++}`);
          params.push(today);
        } else if (token === 'next7') {
          const end = new Date(now); end.setDate(end.getDate() + 7);
          dateConds.push(`(renewal_date >= $${paramIndex++} AND renewal_date <= $${paramIndex++})`);
          params.push(today, end.toISOString().split('T')[0]);
        } else if (token === 'next30') {
          const end = new Date(now); end.setDate(end.getDate() + 30);
          dateConds.push(`(renewal_date >= $${paramIndex++} AND renewal_date <= $${paramIndex++})`);
          params.push(today, end.toISOString().split('T')[0]);
        } else if (token === 'next60') {
          const end = new Date(now); end.setDate(end.getDate() + 60);
          dateConds.push(`(renewal_date >= $${paramIndex++} AND renewal_date <= $${paramIndex++})`);
          params.push(today, end.toISOString().split('T')[0]);
        } else if (token === 'next90') {
          const end = new Date(now); end.setDate(end.getDate() + 90);
          dateConds.push(`(renewal_date >= $${paramIndex++} AND renewal_date <= $${paramIndex++})`);
          params.push(today, end.toISOString().split('T')[0]);
        } else if (token === 'this_month') {
          dateConds.push(`(renewal_date >= DATE_TRUNC('month', CURRENT_DATE) AND renewal_date < DATE_TRUNC('month', CURRENT_DATE) + INTERVAL '1 month')`);
        } else if (token === 'next_month') {
          dateConds.push(`(renewal_date >= DATE_TRUNC('month', CURRENT_DATE) + INTERVAL '1 month' AND renewal_date < DATE_TRUNC('month', CURRENT_DATE) + INTERVAL '2 month')`);
        } else if (token === 'prev_month') {
          dateConds.push(`(renewal_date >= DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '1 month' AND renewal_date < DATE_TRUNC('month', CURRENT_DATE))`);
        } else if (token.startsWith('m_')) {
          const m = parseInt(token.replace('m_', ''), 10);
          if (m >= 1 && m <= 12) {
            dateConds.push(`EXTRACT(MONTH FROM renewal_date) = $${paramIndex++}`);
            params.push(m);
          }
        } else if (/^\d{1,2}$/.test(token)) {
          const m = parseInt(token, 10);
          if (m >= 1 && m <= 12) {
            dateConds.push(`EXTRACT(MONTH FROM renewal_date) = $${paramIndex++}`);
            params.push(m);
          }
        } else if (/^\d{4}-\d{2}$/.test(token)) {
          const [yr, mo] = token.split('-').map(Number);
          dateConds.push(`(EXTRACT(YEAR FROM renewal_date) = $${paramIndex++} AND EXTRACT(MONTH FROM renewal_date) = $${paramIndex++})`);
          params.push(yr, mo);
        }
      }

      if (dateConds.length > 0) {
        query += ` AND (${dateConds.join(' OR ')})`;
      }
    }

    // Value range filter (supports multi-select comma-separated value tokens)
    if (valueRange && valueRange !== 'all' && valueRange.trim() !== '') {
      const valTokens = valueRange.split(',').map(v => v.trim()).filter(Boolean);
      const valConds = [];
      for (const token of valTokens) {
        if (token === 'under50k') {
          valConds.push(`value < $${paramIndex++}`);
          params.push(50000);
        } else if (token === '50k-1l') {
          valConds.push(`(value >= $${paramIndex++} AND value < $${paramIndex++})`);
          params.push(50000, 100000);
        } else if (token === '1l-5l') {
          valConds.push(`(value >= $${paramIndex++} AND value < $${paramIndex++})`);
          params.push(100000, 500000);
        } else if (token === 'above5l') {
          valConds.push(`value >= $${paramIndex++}`);
          params.push(500000);
        }
      }
      if (valConds.length > 0) {
        query += ` AND (${valConds.join(' OR ')})`;
      }
    }

    // RBAC v2: row-level scoping by role. Appended after every other filter
    // above, unconditionally, so no combination of query params can widen
    // it. super_admin sees everything; dept_admin is scoped to their
    // department; user is scoped to their category AND their own
    // owner/assignment (see server/utils/scope.js for why both).
    {
      const { clause, params: scopeParams } = buildScopeClause(req.user, paramIndex, '', req.tenant);
      query += clause;
      params.push(...scopeParams);
      paramIndex += scopeParams.length;
    }

    const countQuery = query.replace('SELECT *', 'SELECT COUNT(*) as total');
    const { rows: countRows } = await db.query(countQuery, params);
    const total = parseInt(countRows[0].total);

    const validSorts = ['client_name', 'renewal_date', 'value', 'status', 'created_at', 'unique_id'];
    const sortCol = validSorts.includes(sort) ? sort : 'renewal_date';
    const sortOrder = order ? (order.toLowerCase() === 'desc' ? 'DESC' : 'ASC') : 'ASC';
    
    const sortTierSql = `CASE 
      -- Cancelled renewals at the very bottom of the table
      WHEN LOWER(COALESCE(renewal_confirmation, '')) IN ('cancelled', 'lost', 'service_discontinued')
        OR LOWER(COALESCE(status, '')) = 'cancelled'
        OR LOWER(COALESCE(edit_status, '')) = 'cancelled'
      THEN 3
      -- Expired records
      WHEN status = 'Expired' OR renewal_date < CURRENT_DATE
      THEN 2
      -- Renewed / Completed / Called data
      WHEN status = 'Renewed' 
        OR LOWER(COALESCE(renewal_confirmation, '')) = 'renewed'
        OR LOWER(COALESCE(follow_up_status, '')) LIKE '%completed%'
        OR LOWER(COALESCE(follow_up_status, '')) LIKE '%called%'
      THEN 1 
      -- Active renewals on top
      ELSE 0 
    END ASC`;

    if (sortCol === 'renewal_date') {
      query += ` ORDER BY CASE WHEN renewal_date IS NULL THEN 1 ELSE 0 END ASC, renewal_date ${sortOrder}, ${sortTierSql}`;
    } else {
      query += ` ORDER BY ${sortTierSql}, ${sortCol} ${sortOrder}`;
    }

    const parsedLimit = limit === 'all' ? 100000 : (parseInt(limit) || 10000);
    const offset = (parseInt(page) - 1) * parsedLimit;
    query += ` LIMIT $${paramIndex++} OFFSET $${paramIndex++}`;
    params.push(parsedLimit, offset);

    const { rows: renewals } = await db.query(query, params);

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const enriched = renewals.map(r => {
      if (!r.renewal_date) {
        return { ...r, days_left: null, value: parseFloat(r.value) };
      }
      const renewalDate = new Date(r.renewal_date);
      renewalDate.setHours(0, 0, 0, 0);
      const daysLeft = Math.ceil((renewalDate - today) / (1000 * 60 * 60 * 24));
      return { ...r, days_left: daysLeft, value: parseFloat(r.value) };
    });

    res.json({
      data: sanitizeRenewalsList(enriched, req.user, req.tenant),
      pagination: {
        total,
        page: parseInt(page),
        limit: parseInt(limit),
        totalPages: Math.ceil(total / parseInt(limit)),
      },
    });
  } catch (err) {
    console.error('Get renewals error:', err);
    res.status(500).json({ error: 'Failed to fetch renewals.' });
  }
});

// Get all record edits by CST (sales) and admin
router.get('/edits-history', authenticateToken, async (req, res) => {
  try {
    const { limit = 50 } = req.query;
    const params = [parseInt(limit)];
    let scopeClause = '';
    const scope = buildScopeClause(req.user, 2, 'r');
    if (scope.clause) {
      scopeClause = 'WHERE 1=1' + scope.clause;
      params.push(...scope.params);
    }
    const { rows } = await db.query(`
      SELECT rh.*, u.full_name as performed_by_name, u.role as performed_by_role,
             r.unique_id, r.client_name, r.service, r.value, r.renewal_date, r.status
      FROM renewal_history rh
      JOIN users u ON rh.performed_by = u.id
      LEFT JOIN renewals r ON rh.renewal_id = r.id
      ${scopeClause}
      ORDER BY rh.performed_at DESC
      LIMIT $1
    `, params);
    res.json(rows);
  } catch (err) {
    console.error('Edits history error:', err);
    res.status(500).json({ error: 'Failed to fetch edits history.' });
  }
});

// Manual scheduler trigger - Admin only
router.post('/trigger-scheduler', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  try {
    const { processRenewals } = await import('../services/scheduler.js');
    processRenewals().catch(err => console.error('Scheduler trigger error (non-blocking):', err)); // fire async
    res.json({ message: 'Scheduler triggered. Check server logs for email send status.' });
  } catch (err) {
    console.error('Manual scheduler trigger error:', err);
    res.status(500).json({ error: 'Failed to trigger scheduler.' });
  }
});

// Get trash count - Admin only
router.get('/trash/count', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  try {
    const scope = buildScopeClause(req.user, 1);
    const { rows } = await db.query(`
      SELECT COUNT(*)::int as count FROM trash_renewals
      WHERE 1=1 ${scope.clause}
    `, scope.params);
    res.json({ count: rows[0]?.count || 0 });
  } catch (err) {
    console.error('Fetch trash count error:', err);
    res.status(500).json({ error: 'Failed to fetch trash count.' });
  }
});

// Get all deleted renewals (Trash) - Admin only
router.get('/trash', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  try {
    const scope = buildScopeClause(req.user, 1);
    const { rows: trash } = await db.query(`
      SELECT * FROM trash_renewals
      WHERE 1=1 ${scope.clause}
      ORDER BY deleted_at DESC
    `, scope.params);

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const enriched = trash.map(r => {
      if (!r.renewal_date) return { ...r, days_left: null, value: parseFloat(r.value) };
      const renewalDate = new Date(r.renewal_date);
      renewalDate.setHours(0, 0, 0, 0);
      const daysLeft = Math.ceil((renewalDate - today) / (1000 * 60 * 60 * 24));
      return { ...r, days_left: daysLeft, value: parseFloat(r.value) };
    });

    res.json({ data: enriched });
  } catch (err) {
    console.error('Fetch trash error:', err);
    res.status(500).json({ error: 'Failed to fetch trash data.' });
  }
});

// Restore multiple renewals - Admin only
router.post('/trash/restore-batch', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: 'No IDs provided for restore.' });
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    // Get all records to restore, scoped so a dept_admin can't bulk-restore
    // another department's trash via a guessed/crafted id list.
    const restoreScope = buildScopeClause(req.user, 2);
    const { rows: renewals } = await client.query(
      `SELECT * FROM trash_renewals WHERE id = ANY($1) ${restoreScope.clause}`,
      [ids, ...restoreScope.params]
    );

    if (renewals.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'No deleted renewals found for provided IDs.' });
    }

    for (const renewal of renewals) {
      // Insert back into renewals (omit id to let auto-increment assign a new one,
      // avoiding conflicts if the original ID was already reused)
      await client.query(`
        INSERT INTO renewals (
          unique_id, client_name, service, renewal_date, value, owner, client_email, sales_email, status,
          locked, follow_up_status, follow_up_remarks, day_30_sent, day_20_sent, day_15_sent, day_10_sent,
          day_5_sent, day_3_sent, day_0_sent, sales_15_sent, sales_5_sent, created_by, created_at, updated_at,
          edit_status, edit_reason, expiry_reason, renewal_confirmation, contact_number, reference_id, invoice_status,
          invoice_number, invoice_value, invoice_sent_date, payment_status, payment_amount, payment_received_date, quotation_number,
          department_id, category_id, tenant_id
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
          $11, $12, $13, $14, $15, $16, $17,
          $18, $19, $20, $21, $22, $23, $24,
          $25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $35, $36, $37, $38, $39, $40, $41
        )
      `, [
        renewal.unique_id, renewal.client_name, renewal.service, renewal.renewal_date, renewal.value, renewal.owner, renewal.client_email, renewal.sales_email, renewal.status,
        renewal.locked, renewal.follow_up_status, renewal.follow_up_remarks, renewal.day_30_sent, renewal.day_20_sent, renewal.day_15_sent, renewal.day_10_sent,
        renewal.day_5_sent, renewal.day_3_sent, renewal.day_0_sent, renewal.sales_15_sent, renewal.sales_5_sent, renewal.created_by, renewal.created_at, renewal.updated_at,
        renewal.edit_status, renewal.edit_reason, renewal.expiry_reason, renewal.renewal_confirmation, renewal.contact_number, renewal.reference_id, renewal.invoice_status,
        renewal.invoice_number, renewal.invoice_value, renewal.invoice_sent_date, renewal.payment_status, renewal.payment_amount, renewal.payment_received_date, renewal.quotation_number || '',
        renewal.department_id, renewal.category_id, renewal.tenant_id
      ]);

      // Remove from trash_renewals
      await client.query('DELETE FROM trash_renewals WHERE id = $1', [renewal.id]);

      await client.query(`
        INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
        VALUES ($1, 'restore', 'renewal', $2, $3)
      `, [req.user.id, renewal.unique_id, `Restored renewal (bulk): ${renewal.client_name} - ${renewal.service}`]);
    }

    // Update ID sequence to prevent serial collision
    await client.query(`SELECT setval('renewals_id_seq', COALESCE((SELECT MAX(id) FROM renewals), 1), true)`);

    await client.query('COMMIT');
    broadcastEvent('renewals_updated', null);
    res.json({ message: `${renewals.length} renewals restored successfully.` });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Batch restore error:', err);
    res.status(500).json({ error: 'Failed to restore renewals in batch.' });
  } finally {
    client.release();
  }
});

// Permanent delete multiple renewals - Admin only
router.post('/trash/delete-batch', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: 'No IDs provided for deletion.' });
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    // Get unique_ids/names for activity logs before deleting, scoped so a
    // dept_admin can't permanently delete another department's trash via a
    // guessed/crafted id list.
    const deleteScope = buildScopeClause(req.user, 2);
    const { rows: renewals } = await client.query(
      `SELECT id, unique_id, client_name, service FROM trash_renewals WHERE id = ANY($1) ${deleteScope.clause}`,
      [ids, ...deleteScope.params]
    );

    if (renewals.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'No deleted renewals found for provided IDs.' });
    }

    // Delete permanently from trash_renewals — only the scoped subset found above.
    await client.query('DELETE FROM trash_renewals WHERE id = ANY($1)', [renewals.map(r => r.id)]);

    for (const renewal of renewals) {
      await client.query(`
        INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
        VALUES ($1, 'permanent_delete', 'renewal', $2, $3)
      `, [req.user.id, renewal.unique_id, `Permanently deleted renewal (bulk): ${renewal.client_name} - ${renewal.service}`]);
    }

    await client.query('COMMIT');
    broadcastEvent('renewals_updated', null);
    res.json({ message: `${renewals.length} renewals permanently deleted.` });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Batch delete error:', err);
    res.status(500).json({ error: 'Failed to permanently delete renewals in batch.' });
  } finally {
    client.release();
  }
});

// Update invoice status - Sales and Admin
router.patch('/:id/invoice', authenticateToken, requireRole('super_admin', 'dept_admin', 'user'), async (req, res) => {
  const { invoice_status, invoice_number, invoice_value, invoice_sent_date, invoice_type } = req.body;
  const docType = (invoice_type === 'Sales Order') ? 'Sales Order' : 'Invoice';
  if (!['Sent', 'Not'].includes(invoice_status)) {
    return res.status(400).json({ error: 'Invalid invoice_status. Must be "Sent" or "Not".' });
  }
  try {
    if (!(await fetchAndCheckOwnership(req.params.id, req, res))) return;

    let query, params;
    if (invoice_status === 'Sent') {
      if (!invoice_number || invoice_value === undefined || invoice_value === null || !invoice_sent_date) {
        return res.status(400).json({ error: `${docType} Number, Value, and Sent Date are required.` });
      }
      query = `
        UPDATE renewals 
        SET invoice_status = $1, 
            invoice_value = $2, 
            invoice_sent_date = $3, 
            invoice_number = $4,
            invoice_type = $5,
            updated_at = CURRENT_TIMESTAMP 
        WHERE id = $6 
        RETURNING *
      `;
      params = [invoice_status, parseFloat(invoice_value), invoice_sent_date, invoice_number, docType, req.params.id];
    } else {
      query = `
        UPDATE renewals 
        SET invoice_status = $1, 
            invoice_number = NULL, 
            invoice_value = NULL, 
            invoice_sent_date = NULL, 
            invoice_type = 'Invoice',
            updated_at = CURRENT_TIMESTAMP 
        WHERE id = $2 
        RETURNING *
      `;
      params = [invoice_status, req.params.id];
    }

    const { rows } = await db.query(query, params);
    if (rows.length === 0) return res.status(404).json({ error: 'Renewal not found.' });

    const r = rows[0];
    const message = invoice_status === 'Sent'
      ? `${docType} details updated for client "${r.client_name}" (${r.service}): ${docType} #${invoice_number}, Value: ₹${parseFloat(invoice_value).toLocaleString('en-IN')}.`
      : `${docType} marked as not sent for client "${r.client_name}" (${r.service}).`;
    await notifyAdminAndSales(`${docType} Updated`, message, 'info', `/renewals?search=${r.unique_id}`);

    broadcastEvent('renewals_updated', rows[0]);
    res.json(rows[0]);
  } catch (err) {
    console.error('Invoice status update error:', err);
    res.status(500).json({ error: 'Failed to update invoice status.' });
  }
});

// Public signed unsubscribe endpoint (Section 8.1, D-14)
// Distinct vendors visible to the caller — feeds the Vendor column filter.
router.get('/vendors', authenticateToken, async (req, res) => {
  try {
    const scope = buildScopeClause(req.user, 1, '', req.tenant);
    const { rows } = await db.query(
      `SELECT DISTINCT TRIM(vendor) AS vendor FROM renewals
       WHERE is_deleted = false AND vendor IS NOT NULL AND TRIM(vendor) <> ''${scope.clause}
       ORDER BY 1`,
      scope.params
    );
    res.json(rows.map(r => r.vendor));
  } catch (err) {
    console.error('[renewals/vendors]', err);
    res.status(500).json({ error: 'Failed to load vendors.' });
  }
});

router.get('/:id/unsubscribe', async (req, res) => {
  const { token } = req.query;
  if (!token) {
    return res.status(400).send(`
      <!DOCTYPE html><html><body style="font-family:sans-serif;padding:40px;text-align:center;">
        <h2>Invalid Link</h2><p>An unsubscribe token is required.</p>
      </body></html>
    `);
  }

  const verified = verifyOptOutToken(token);
  if (!verified || String(verified.renewalId) !== String(req.params.id)) {
    return res.status(400).send(`
      <!DOCTYPE html><html><body style="font-family:sans-serif;padding:40px;text-align:center;">
        <h2>Invalid or Expired Link</h2><p>This unsubscribe link is invalid or has expired.</p>
      </body></html>
    `);
  }

  try {
    const { rows } = await db.query(
      `UPDATE renewals SET stop_email = TRUE, updated_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING client_name, service`,
      [req.params.id]
    );

    if (rows.length === 0) {
      return res.status(404).send('Renewal not found.');
    }

    const { client_name, service } = rows[0];
    res.send(`
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Unsubscribe Confirmed</title>
      </head>
      <body style="margin:0;padding:40px 16px;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;">
        <table align="center" width="500" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:16px;padding:36px;box-shadow:0 4px 20px rgba(0,0,0,0.06);border:1px solid #e2e8f0;text-align:center;">
          <tr>
            <td>
              <div style="width:48px;height:48px;background:#ecfdf5;border-radius:50%;margin:0 auto 16px;line-height:48px;font-size:24px;">✅</div>
              <h2 style="margin:0 0 10px 0;font-size:20px;font-weight:700;">Unsubscribe Confirmed</h2>
              <p style="margin:0 0 16px 0;color:#64748b;font-size:14px;line-height:1.5;">
                You have successfully unsubscribed from automated renewal notifications for <strong>${escapeHtml(service)}</strong> (${escapeHtml(client_name)}).
              </p>
              <p style="margin:0;color:#94a3b8;font-size:12px;">
                You will no longer receive automated reminder emails regarding this contract. If this was done in error, please contact your account manager.
              </p>
            </td>
          </tr>
        </table>
      </body>
      </html>
    `);
  } catch (err) {
    console.error('Unsubscribe error:', err);
    res.status(500).send('Internal server error processing unsubscribe request.');
  }
});

// JSON API opt-out endpoint (supports either signed token or authenticated user)
router.post('/:id/opt-out', async (req, res) => {
  const token = req.query.token || req.body?.token;
  if (token) {
    const verified = verifyOptOutToken(token);
    if (!verified || String(verified.renewalId) !== String(req.params.id)) {
      return res.status(400).json({ error: 'Invalid or expired opt-out token.' });
    }
  } else {
    // If no token, require authenticated user
    return authenticateToken(req, res, async () => {
      if (!(await fetchAndCheckOwnership(req.params.id, req, res))) return;
      await performOptOut(req.params.id, res);
    });
  }

  await performOptOut(req.params.id, res);
});

async function performOptOut(renewalId, res) {
  try {
    const { rows } = await db.query(
      `UPDATE renewals SET stop_email = TRUE, updated_at = CURRENT_TIMESTAMP WHERE id = $1 RETURNING id, client_name, service, stop_email`,
      [renewalId]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Renewal not found.' });
    res.json({ success: true, message: `Successfully opted out from reminder emails for ${rows[0].client_name}.`, data: rows[0] });
  } catch (err) {
    console.error('Opt-out error:', err);
    res.status(500).json({ error: 'Failed to process opt-out.' });
  }
}

// Toggle stop_email for a single client renewal record - Sales and Admin
router.patch('/:id/stop-email', authenticateToken, requireRole('super_admin', 'dept_admin', 'user'), async (req, res) => {
  const { stop_email } = req.body;
  if (typeof stop_email !== 'boolean') {
    return res.status(400).json({ error: 'stop_email must be a boolean.' });
  }

  try {
    if (!(await fetchAndCheckOwnership(req.params.id, req, res))) return;

    const { rows } = await db.query(
      `UPDATE renewals SET stop_email = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 RETURNING *`,
      [stop_email, req.params.id]
    );

    if (rows.length === 0) return res.status(404).json({ error: 'Renewal not found.' });

    const r = rows[0];
    res.json({ message: `Email reminders ${stop_email ? 'stopped' : 'resumed'} for ${r.client_name}.`, data: r });
  } catch (err) {
    console.error('Stop email toggle error:', err);
    res.status(500).json({ error: 'Failed to update email setting.' });
  }
});

// Batch stop/resume email for multiple client renewals - Sales and Admin
router.post('/batch-stop-email', authenticateToken, requireRole('super_admin', 'dept_admin', 'user'), async (req, res) => {
  const { ids, stop_email } = req.body;
  if (!Array.isArray(ids) || ids.length === 0 || typeof stop_email !== 'boolean') {
    return res.status(400).json({ error: 'Invalid payload. Expecting ids array and stop_email boolean.' });
  }

  try {
    const scopedIds = await filterIdsByOwnership(ids, req);
    const { rows } = await db.query(
      `UPDATE renewals SET stop_email = $1, updated_at = CURRENT_TIMESTAMP WHERE id = ANY($2) RETURNING *`,
      [stop_email, scopedIds]
    );

    res.json({ message: `Successfully ${stop_email ? 'stopped' : 'resumed'} emails for ${rows.length} client(s).`, data: rows });
  } catch (err) {
    console.error('Batch stop email error:', err);
    res.status(500).json({ error: 'Failed to batch update email settings.' });
  }
});

// Batch update status / renewal confirmation
router.post('/batch-update-status', authenticateToken, requireRole('super_admin', 'dept_admin', 'user'), async (req, res) => {
  const { ids, status, renewal_confirmation } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: 'Invalid payload. Expecting ids array.' });
  }

  try {
    const scopedIds = await filterIdsByOwnership(ids, req);
    if (status) {
      await db.query(`UPDATE renewals SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = ANY($2)`, [status, scopedIds]);
    }
    if (renewal_confirmation) {
      await db.query(`UPDATE renewals SET renewal_confirmation = $1, updated_at = CURRENT_TIMESTAMP WHERE id = ANY($2)`, [renewal_confirmation, scopedIds]);
    }

    await db.query(`
      INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
      VALUES ($1, 'bulk_status_update', 'renewals', 'BULK', $2)
    `, [req.user.id, `Bulk updated ${scopedIds.length} renewal records.`]);

    res.json({ message: `Successfully updated ${scopedIds.length} renewal record(s).` });
  } catch (err) {
    console.error('Batch update status error:', err);
    res.status(500).json({ error: 'Failed to bulk update status.' });
  }
});

// Batch send reminder emails
router.post('/batch-send-reminder', authenticateToken, requireRole('super_admin', 'dept_admin', 'user'), async (req, res) => {
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: 'Invalid payload. Expecting ids array.' });
  }

  try {
    const scopedIds = await filterIdsByOwnership(ids, req);
    const { rows: selectedRenewals } = await db.query('SELECT * FROM renewals WHERE id = ANY($1) AND is_deleted = false', [scopedIds]);
    const { sendEmail } = await import('../services/emailService.js');

    let sentCount = 0;
    for (const r of selectedRenewals) {
      if (!r.client_email) continue;
      const html = `
        <div style="font-family: sans-serif; padding: 20px; color: #333;">
          <h2>Renewal Reminder</h2>
          <p>Dear ${escapeHtml(r.client_name)},</p>
          <p>This is a friendly reminder regarding your upcoming renewal for <strong>${escapeHtml(r.service)}</strong> due on <strong>${r.renewal_date ? new Date(r.renewal_date).toLocaleDateString('en-IN') : 'N/A'}</strong>.</p>
          <p>Please contact us to confirm your renewal.</p>
          <br>
          <p>Regards,<br>MarsLab Renewal Team</p>
        </div>
      `;
      const result = await sendEmail({
        to: r.client_email,
        subject: `Renewal Reminder: ${r.service}`,
        html
      });

      if (result.success) {
        sentCount++;
        await db.query(`
          INSERT INTO email_logs (renewal_id, client_name, service, recipient_email, recipient_type, email_type, subject, status, error_message)
          VALUES ($1, $2, $3, $4, 'client', 'manual_reminder', $5, 'sent', null)
        `, [r.id, r.client_name, r.service, r.client_email, `Renewal Reminder: ${r.service}`]);
      }
    }

    res.json({ message: `Successfully sent reminder emails to ${sentCount} client(s).` });
  } catch (err) {
    console.error('Batch send reminder error:', err);
    res.status(500).json({ error: 'Failed to send batch reminder emails.' });
  }
});

// Batch delete renewals (Admin only)
router.post('/batch-delete', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: 'Invalid payload. Expecting ids array.' });
  }

  try {
    const allowedIds = await filterIdsByOwnership(ids, req);
    if (allowedIds.length === 0) {
      return res.status(403).json({ error: 'You do not have access to these records.' });
    }
    await db.query(`UPDATE renewals SET is_deleted = true, updated_at = CURRENT_TIMESTAMP WHERE id = ANY($1)`, [allowedIds]);

    await db.query(`
      INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
      VALUES ($1, 'batch_delete', 'renewals', 'BULK', $2)
    `, [req.user.id, `Admin bulk deleted ${allowedIds.length} renewal record(s).`]);

    res.json({ message: `Successfully deleted ${allowedIds.length} renewal record(s).` });
  } catch (err) {
    console.error('Batch delete error:', err);
    res.status(500).json({ error: 'Failed to batch delete renewals.' });
  }
});

// Update payment details - Sales and Admin (M9: payment_state is single source of truth)
router.patch('/:id/payment', authenticateToken, requireRole('super_admin', 'dept_admin', 'user'), async (req, res) => {
  let { payment_status, payment_state, payment_amount, payment_received_date } = req.body;

  // Resolve canonical payment_state
  if (payment_state) {
    const validStates = ['paid', 'partially_paid', 'unpaid', 'overdue', 'unknown'];
    if (!validStates.includes(payment_state.toLowerCase())) {
      return res.status(400).json({ error: `Invalid payment_state. Must be one of: ${validStates.join(', ')}` });
    }
    payment_state = payment_state.toLowerCase();
    if (!payment_status) {
      payment_status = payment_state === 'paid' ? 'Yes' : 'No';
    }
  } else if (payment_status) {
    if (!['Yes', 'No'].includes(payment_status)) {
      return res.status(400).json({ error: 'Invalid payment_status. Must be "Yes" or "No".' });
    }
    payment_state = payment_status === 'Yes' ? 'paid' : 'unpaid';
  } else {
    return res.status(400).json({ error: 'Either payment_state or payment_status is required.' });
  }

  try {
    if (!(await fetchAndCheckOwnership(req.params.id, req, res))) return;

    let query, params;
    if (payment_state === 'paid' || payment_state === 'partially_paid') {
      if (payment_amount === undefined || payment_amount === null || !payment_received_date) {
        return res.status(400).json({ error: 'Payment Amount and Payment Received Date are required when status is paid or partially_paid.' });
      }
      query = `
        UPDATE renewals 
        SET payment_state = $1,
            payment_status = $2, 
            payment_amount = $3, 
            payment_received_date = $4, 
            updated_at = CURRENT_TIMESTAMP 
        WHERE id = $5 
        RETURNING *
      `;
      params = [payment_state, payment_status, parseFloat(payment_amount), payment_received_date, req.params.id];
    } else {
      query = `
        UPDATE renewals 
        SET payment_state = $1,
            payment_status = $2, 
            payment_amount = NULL, 
            payment_received_date = NULL, 
            updated_at = CURRENT_TIMESTAMP 
        WHERE id = $3 
        RETURNING *
      `;
      params = [payment_state, payment_status, req.params.id];
    }

    const { rows } = await db.query(query, params);
    if (rows.length === 0) return res.status(404).json({ error: 'Renewal not found.' });

    const r = rows[0];
    console.log(`💰 [Payment Update] Record ${r.unique_id} updated. payment_status=${payment_status}, updated_by=${req.user.fullName} (${req.user.role})`);

    // Notification condition: Trigger if payment status is updated to "Yes" by an authorized role
    if ((req.user.role === 'user' || isAdminLike(req.user.role)) && payment_status === 'Yes') {
      console.log(`💰 [Payment Update] Sending notifications for confirmed payment of ${r.unique_id}...`);
      // 1. Send Cliq notification to sales channels
      try {
        const formattedAmount = parseFloat(payment_amount).toLocaleString('en-IN');
        const formattedDate = new Date(payment_received_date).toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
        const cliqMessage = `💰 *Payment Received*\n*Client ID:* ${r.unique_id}\n*Client:* ${r.client_name}\n*Service:* ${r.service}\n*Amount:* ₹${formattedAmount}\n*Received Date:* ${formattedDate}\n*Updated By:* ${req.user.fullName || 'Sales'} (${req.user.role || 'sales'})`;
      sendCliqNotification(cliqMessage, true)  // Sales channel
        .catch(err => console.error('Cliq notification failed (non-blocking):', err.message));
      } catch (cliqErr) {
        console.error('   ❌ Failed to send payment cliq notification:', cliqErr.message);
      }

      // 2. Send email to admin and CST (sales) team
      try {
        const { rows: admins } = await db.query(`SELECT email FROM users WHERE role IN ('super_admin','dept_admin') AND is_active = true`);
        const { rows: salesUsers } = await db.query(`SELECT email FROM users WHERE role = 'user' AND is_active = true`);
        
        const adminEmails = admins.map(a => a.email).filter(Boolean);
        const salesEmails = salesUsers.map(s => s.email).filter(Boolean);

        console.log(`   Admins: ${adminEmails.join(', ')} | Sales/CST: ${salesEmails.join(', ')}`);

        if (adminEmails.length > 0) {
          const { sendEmail } = await import('../services/emailService.js');
          const formattedAmount = parseFloat(payment_amount).toLocaleString('en-IN');
          const formattedDate = new Date(payment_received_date).toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
          
          const subject = `[Payment Alert] Payment Received for ${r.client_name}`;
          const html = `
            <div style="font-family: sans-serif; padding: 20px; line-height: 1.5; color: #333;">
              <h2 style="color: #10b981; margin-bottom: 20px;">💰 Payment Confirmed</h2>
              <p>Hello,</p>
              <p>A payment has been successfully recorded for the following client renewal:</p>
              <table style="width: 100%; border-collapse: collapse; margin: 20px 0;">
                <tr style="background-color: #f9fafb;">
                  <td style="padding: 10px; border: 1px solid #e5e7eb; font-weight: bold; width: 180px;">Client ID</td>
                  <td style="padding: 10px; border: 1px solid #e5e7eb;">${escapeHtml(r.unique_id)}</td>
                </tr>
                <tr>
                  <td style="padding: 10px; border: 1px solid #e5e7eb; font-weight: bold;">Client Name</td>
                  <td style="padding: 10px; border: 1px solid #e5e7eb;">${escapeHtml(r.client_name)}</td>
                </tr>
                <tr style="background-color: #f9fafb;">
                  <td style="padding: 10px; border: 1px solid #e5e7eb; font-weight: bold;">Service</td>
                  <td style="padding: 10px; border: 1px solid #e5e7eb;">${escapeHtml(r.service)}</td>
                </tr>
                <tr>
                  <td style="padding: 10px; border: 1px solid #e5e7eb; font-weight: bold;">Payment Amount</td>
                  <td style="padding: 10px; border: 1px solid #e5e7eb; font-weight: bold; color: #10b981;">₹${formattedAmount}</td>
                </tr>
                <tr style="background-color: #f9fafb;">
                  <td style="padding: 10px; border: 1px solid #e5e7eb; font-weight: bold;">Payment Date</td>
                  <td style="padding: 10px; border: 1px solid #e5e7eb;">${formattedDate}</td>
                </tr>
                <tr>
                  <td style="padding: 10px; border: 1px solid #e5e7eb; font-weight: bold;">Recorded By</td>
                  <td style="padding: 10px; border: 1px solid #e5e7eb;">${escapeHtml(req.user.fullName || 'Unknown')} (${escapeHtml(req.user.role || 'unknown')})</td>
                </tr>
              </table>
              <p>Regards,<br/>Renewal Management System</p>
            </div>
          `;
          
          const emailResult = await sendEmail({ to: adminEmails.join(','), cc: salesEmails.join(','), subject, html });
          await db.query(`
            INSERT INTO email_logs (renewal_id, client_name, service, recipient_email, recipient_type, email_type, subject, status, error_message)
            VALUES ($1, $2, $3, $4, 'admin', 'payment_received', $5, $6, $7)
          `, [req.params.id, rows[0].client_name, rows[0].service, adminEmails.join(','), subject, emailResult.success ? 'sent' : 'failed', emailResult.error || null]);
          console.log(`   ✅ Payment emails sent successfully`);
        }
      } catch (emailErr) {
        console.error('   ❌ Failed to send payment email notification:', emailErr.message);
      }
    }

    broadcastEvent('renewals_updated', rows[0]);
    res.json(rows[0]);
  } catch (err) {
    console.error('Payment status update error:', err);
    res.status(500).json({ error: 'Failed to update payment status.' });
  }
});

// Restore renewal - Admin only
router.put('/:id/restore', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  try {
    const { rows } = await db.query('SELECT * FROM trash_renewals WHERE id = $1', [req.params.id]);
    const renewal = rows[0];
    if (!renewal) return res.status(404).json({ error: 'Deleted renewal not found.' });
    if (req.user.role === 'dept_admin' && renewal.department_id !== req.user.departmentId) {
      return res.status(403).json({ error: 'You do not have access to this record.' });
    }

    // Insert back into renewals (omit id to let auto-increment assign a new one,
    // avoiding conflicts if the original ID was already reused)
    await db.query(`
      INSERT INTO renewals (
        unique_id, client_name, service, renewal_date, value, owner, client_email, sales_email, status,
        locked, follow_up_status, follow_up_remarks, day_30_sent, day_20_sent, day_15_sent, day_10_sent,
        day_5_sent, day_3_sent, day_0_sent, sales_15_sent, sales_5_sent, created_by, created_at, updated_at,
        edit_status, edit_reason, expiry_reason, renewal_confirmation, contact_number, reference_id, invoice_status,
        invoice_number, invoice_value, invoice_sent_date, payment_status, payment_amount, payment_received_date, quotation_number,
        department_id, category_id, tenant_id
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
        $11, $12, $13, $14, $15, $16, $17,
        $18, $19, $20, $21, $22, $23, $24,
        $25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $35, $36, $37, $38, $39, $40, $41
      )
    `, [
      renewal.unique_id, renewal.client_name, renewal.service, renewal.renewal_date, renewal.value, renewal.owner, renewal.client_email, renewal.sales_email, renewal.status,
      renewal.locked, renewal.follow_up_status, renewal.follow_up_remarks, renewal.day_30_sent, renewal.day_20_sent, renewal.day_15_sent, renewal.day_10_sent,
      renewal.day_5_sent, renewal.day_3_sent, renewal.day_0_sent, renewal.sales_15_sent, renewal.sales_5_sent, renewal.created_by, renewal.created_at, renewal.updated_at,
      renewal.edit_status, renewal.edit_reason, renewal.expiry_reason, renewal.renewal_confirmation, renewal.contact_number, renewal.reference_id, renewal.invoice_status,
      renewal.invoice_number, renewal.invoice_value, renewal.invoice_sent_date, renewal.payment_status, renewal.payment_amount, renewal.payment_received_date, renewal.quotation_number || '',
      renewal.department_id, renewal.category_id, renewal.tenant_id
    ]);

    // Update ID sequence to prevent serial collision
    await db.query(`SELECT setval('renewals_id_seq', COALESCE((SELECT MAX(id) FROM renewals), 1), true)`);

    // Remove from trash_renewals
    await db.query('DELETE FROM trash_renewals WHERE id = $1', [req.params.id]);

    await db.query(`
      INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
      VALUES ($1, 'restore', 'renewal', $2, $3)
    `, [req.user.id, renewal.unique_id, `Restored renewal: ${renewal.client_name} - ${renewal.service}`]);

    broadcastEvent('renewals_updated', null);
    res.json({ message: 'Renewal restored successfully.' });
  } catch (err) {
    console.error('Restore renewal error:', err);
    res.status(500).json({ error: 'Failed to restore renewal.' });
  }
});

// Permanent delete renewal - Admin only
router.delete('/:id/permanent', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  try {
    const { rows } = await db.query('SELECT * FROM trash_renewals WHERE id = $1', [req.params.id]);
    const renewal = rows[0];
    if (!renewal) return res.status(404).json({ error: 'Deleted renewal not found.' });
    if (!assertRenewalOwnership(renewal, req, res)) return;

    // Since it was already deleted from renewals, related history/logs were cascade-deleted.
    // We just delete from trash_renewals.
    await db.query('DELETE FROM trash_renewals WHERE id = $1', [req.params.id]);

    await db.query(`
      INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
      VALUES ($1, 'delete_permanent', 'renewal', $2, $3)
    `, [req.user.id, renewal.unique_id, `Permanently deleted renewal: ${renewal.client_name} - ${renewal.service}`]);

    broadcastEvent('renewals_updated', null);
    res.json({ message: 'Renewal permanently deleted.' });
  } catch (err) {
    console.error('Permanent delete error:', err);
    res.status(500).json({ error: 'Failed to permanently delete renewal.' });
  }
});

// Get expired renewals with no expiry reason
router.get('/expired-no-reason', authenticateToken, async (req, res) => {
  try {
    const scope = buildScopeClause(req.user, 1);
    const params = scope.params;
    const { rows } = await db.query(`
      SELECT * FROM renewals
      WHERE status = 'Expired'
        AND (expiry_reason IS NULL OR TRIM(expiry_reason) = '')
        AND is_deleted = false
        ${scope.clause}
      ORDER BY renewal_date ASC
    `, params);
    res.json(rows);
  } catch (err) {
    console.error('Fetch expired no reason error:', err);
    res.status(500).json({ error: 'Failed to fetch expired renewals.' });
  }
});

// PERF: syncRenewalConfirmationStatus (single-row UPDATE x2) used to run on
// every GET /:id — a read endpoint doing writes on the critical path, tripling
// its round trips to the DB (2 UPDATEs + the SELECT, sequential/awaited).
// The identical transition logic already runs every 15 minutes in
// server/services/scheduler.js's processRenewals() — this was 100%
// redundant, not a different behavior. Removed; a renewal's
// renewal_confirmation now settles within the existing 15-min cron cycle
// instead of instantly on view, which is imperceptible for a value that only
// flips once at the 30-day boundary.

// Get single renewal
router.get('/:id', authenticateToken, async (req, res, next) => {
  try {
    const paramId = req.params.id;
    if (paramId === 'export-all') return next('route');   // registered further down: must not be read as an id
    if (!paramId || (isNaN(Number(paramId)) && !/^[0-9a-fA-F-]{36}$/.test(paramId))) {
      return res.status(400).json({ error: 'Invalid renewal ID parameter.' });
    }

    const { rows } = await db.query('SELECT * FROM renewals WHERE id = $1', [req.params.id]);
    const renewal = rows[0];
    if (!renewal) return res.status(404).json({ error: 'Renewal not found.' });
    if (!assertRenewalOwnership(renewal, req, res)) return;

    if (!renewal.renewal_date) {
      renewal.days_left = null;
    } else {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const renewalDate = new Date(renewal.renewal_date);
      renewalDate.setHours(0, 0, 0, 0);
      renewal.days_left = Math.ceil((renewalDate - today) / (1000 * 60 * 60 * 24));
    }
    renewal.value = parseFloat(renewal.value);

    res.json(sanitizeRenewalForUser(renewal, req.user, req.tenant));
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch renewal.' });
  }
});

// Create renewal
router.post('/', authenticateToken, requireRole('super_admin', 'dept_admin', 'user'), async (req, res) => {
  try {
    const {
      client_name, service, renewal_date, value, owner, client_email, sales_email, contact_number, reference_id, plan_period, plan_duration, invoice_number, quotation_number,
      product, description, quantity, purchase_cost, total_purchase_cost, sales_cost, total_sales_cost, profit, vendor, entity,
      department_id: bodyDepartmentId, category_id: bodyCategoryId, contact_person, client_address
    } = req.body;

    // D-15: Configurable required fields (Section 4.5)
    const configuredRequired = Array.isArray(req.tenant?.required_renewal_fields)
      ? req.tenant.required_renewal_fields
      : ['client_name', 'service', 'renewal_date', 'client_email'];

    const fieldAliasMap = {
      client: 'client_name',
      category_id: 'service',
      service_id: 'service',
      contact_person: 'owner',
      invoice_no: 'invoice_number',
    };

    const missingFields = configuredRequired.filter(field => {
      const actualKey = fieldAliasMap[field] || field;
      const val = req.body[actualKey];
      return val === undefined || val === null || String(val).trim() === '';
    });

    if (missingFields.length > 0) {
      return res.status(400).json({
        error: `Required renewal fields missing: ${missingFields.join(', ')}.`,
        missingFields
      });
    }

    const resolvedOwner = (owner || req.user.fullName || 'Admin').trim();

    const resolvedScope = await resolveScopeForCreate(req, res, bodyDepartmentId, bodyCategoryId);
    if (!resolvedScope) return;

    // SECURITY: Enforce max length on text fields to prevent DB truncation/overflow
    if ([client_name, service, resolvedOwner].filter(Boolean).some(v => v && v.length > 255)) {
      return res.status(400).json({ error: 'Client Name, Service, and Contact Person must not exceed 255 characters.' });
    }
    if ((client_email && client_email.length > 255) || (sales_email && sales_email.length > 255)) {
      return res.status(400).json({ error: 'Email fields must not exceed 255 characters.' });
    }
    if (contact_number && contact_number.length > 50) {
      return res.status(400).json({ error: 'Contact number must not exceed 50 characters.' });
    }
    if (reference_id && reference_id.length > 100) {
      return res.status(400).json({ error: 'Reference ID must not exceed 100 characters.' });
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const rDate = new Date(renewal_date);
    rDate.setHours(0, 0, 0, 0);
    const daysLeft = Math.ceil((rDate - today) / (1000 * 60 * 60 * 24));
    const computedStatus = daysLeft < 0 ? 'Expired' : daysLeft <= 30 ? 'Pending Renewal' : 'Active';
    const computedRenewalConfirmation = daysLeft > 30 ? 'renewed' : 'pending';

    // D-13 & M2: Atomic per-tenant sequential ID generation
    const tenantId = req.user?.tenantId || req.tenant?.id;
    const idPrefix = req.tenant?.id_prefix || 'RMT';

    // M6: Plan limit enforcement — check before any DB write
    const planClient = await db.connect();
    try {
      await planClient.query('BEGIN');
      await assertWithinPlan(planClient, tenantId, 'renewal', 1);
      await planClient.query('COMMIT');
    } catch (planErr) {
      await planClient.query('ROLLBACK');
      planClient.release();
      if (planErr.code === 'PLAN_LIMIT') {
        return res.status(402).json({
          code: 'PLAN_LIMIT',
          resource: planErr.resource,
          limit: planErr.limit,
          used: planErr.used,
          message: `You have reached your plan limit of ${planErr.limit} active renewals. Please upgrade your plan.`,
          upgradeUrl: '/billing',
        });
      }
      throw planErr;
    }
    planClient.release();

    const unique_id = await getNextRenewalId(tenantId, idPrefix);

    const finalSalesEmail = (sales_email || '').toLowerCase().trim();
    const flags = getEmailFlags(renewal_date);
    const fin = computeRenewalFinancials({ quantity, purchase_cost, sales_cost });

    const { rows: result } = await db.query(`
      INSERT INTO renewals (
        unique_id, client_name, service, renewal_date, value, owner, client_email, sales_email, contact_number, reference_id, status, locked, created_by,
        day_30_sent, day_20_sent, day_15_sent, day_10_sent, day_5_sent, day_3_sent, day_0_sent, sales_15_sent, sales_5_sent, sales_3_sent, plan_period, renewal_confirmation, invoice_number, plan_duration,
        product, description, quantity, purchase_cost, total_purchase_cost, sales_cost, total_sales_cost, profit, vendor, entity, quotation_number, department_id, category_id, tenant_id
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 1, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $35, $36, $37, $38, $39, $40)
      RETURNING id
    `, [
      unique_id, client_name, service, renewal_date, value || 0, resolvedOwner, client_email, finalSalesEmail, contact_number || '', reference_id || '', computedStatus, req.user.id,
      flags.day_30_sent, flags.day_20_sent, flags.day_15_sent, flags.day_10_sent, flags.day_5_sent, flags.day_3_sent, flags.day_0_sent, flags.sales_15_sent, flags.sales_5_sent, flags.sales_3_sent,
      normalizePlanPeriod(plan_period), computedRenewalConfirmation, invoice_number || '', parseInt(plan_duration) || 1,
      product || '', description || '', fin.quantity, fin.purchase_cost, fin.total_purchase_cost, fin.sales_cost, fin.total_sales_cost, fin.profit, vendor || '', (entity || '').trim().toUpperCase(),
      quotation_number || '', resolvedScope.department_id, resolvedScope.category_id, tenantId
    ]);

    const newId = result[0].id;

    // Client contact details (shown read-only to the Infra Manager profile)
    if (contact_person || client_address) {
      await db.query('UPDATE renewals SET contact_person = $1, client_address = $2 WHERE id = $3', [String(contact_person || '').trim() || null, String(client_address || '').trim() || null, newId]);
    }

    if (computedStatus === 'Expired') {
      await db.query(`
        INSERT INTO notifications (role, title, message, type)
        VALUES ('sales', 'Renewal Expired - Reason Required', $1, 'error')
      `, [`${client_name}'s ${service} renewal has expired. Please provide a reason for the expiry.`]);

      sendCliqNotification(`❌ *Renewal Expired*\n*Client:* ${client_name}\n*Service:* ${service}\nClient renewal is expired. Update the reason in RMT application.`, true)
        .catch(err => console.error('Cliq notification failed (non-blocking):', err.message));

      // Email CST/Sales with CC to admin(s)
      try {
        const { rows: admins } = await db.query(`SELECT email FROM users WHERE role IN ('super_admin','dept_admin') AND is_active = true`);
        const { rows: salesUsers } = await db.query(`SELECT email FROM users WHERE role = 'user' AND is_active = true`);
        
        const adminEmailsList = admins.map(a => a.email).filter(Boolean);
        const salesEmailsList = salesUsers.map(s => s.email).filter(Boolean);
        
        const salesEmailsStr = salesEmailsList.join(',') || 'renewals@sidcorptech.net';
        const adminEmailsStr = adminEmailsList.join(',') || 'renewals@sidcorptech.net';

        const tpl = renewalExpiredAdminEmail({
          clientName: client_name, service, uniqueId: unique_id,
          renewalDate: new Date(renewal_date).toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' }),
          owner,
          secondaryEmail: finalSalesEmail,
        });
        const emailResult = await sendEmail({ to: adminEmailsStr, cc: salesEmailsStr, subject: tpl.subject, html: tpl.html });
        await db.query(`
          INSERT INTO email_logs (renewal_id, client_name, service, recipient_email, recipient_type, email_type, subject, status, error_message)
          VALUES ($1, $2, $3, $4, 'admin', 'renewal_expired', $5, $6, $7)
        `, [newId, client_name, service, adminEmailsStr, tpl.subject, emailResult.success ? 'sent' : 'failed', emailResult.error || null]);
      } catch (e) { console.error('Expiry admin email failed:', e.message); }
    }

    await db.query(`
      INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
      VALUES ($1, 'create', 'renewal', $2, $3)
    `, [req.user.id, unique_id, `Created renewal for ${client_name} - ${service}`]);

    await db.query(`
      INSERT INTO renewal_history (renewal_id, action, new_data, performed_by)
      VALUES ($1, 'created', $2, $3)
    `, [newId, JSON.stringify({ client_name, service, renewal_date, value, owner: resolvedOwner, client_email, sales_email, contact_number, reference_id, status: computedStatus, plan_period: plan_period || 'yearly_plan', plan_duration: parseInt(plan_duration) || 1, invoice_number: invoice_number || '' }), req.user.id]);

    await db.query(`
      INSERT INTO notifications (role, title, message, type)
      VALUES ('sales', 'New Renewal Added', $1, 'info')
    `, [`New renewal created for ${client_name} (${service}). Renewal date: ${renewal_date}`]);

    await notifyAdminAndSales(
      'New Renewal Added',
      `New renewal created for ${client_name} (${service}). Renewal date: ${renewal_date}`,
      'info',
      `/renewals?search=${unique_id}`
    );

    sendCliqNotification(`🆕 *New Renewal Added*\n*Client ID:* ${unique_id}\n*Client:* ${client_name}\n*Service:* ${service}\n*Renewal Date:* ${new Date(renewal_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}\n*Value:* ₹${parseFloat(value).toLocaleString('en-IN')}`)
      .catch(err => console.error('Cliq notification failed (non-blocking):', err.message));

    const { rows: createdRows } = await db.query('SELECT * FROM renewals WHERE id = $1', [newId]);
    const created = createdRows[0];
    created.value = parseFloat(created.value);
    broadcastEvent('renewals_updated', created);

    // Trigger scheduler to send emails/notifications for the newly added renewal immediately
    const { processRenewals } = await import('../services/scheduler.js');
    setTimeout(() => processRenewals().catch(err => console.error('Scheduler auto-run error (non-blocking):', err)), 1000);

    res.status(201).json(sanitizeRenewalForUser(created, req.user, req.tenant));

    // M6: Increment usage counter after successful response
    incrementUsage(tenantId, 'renewal', 1).catch(e => console.error('[incrementUsage]', e));
  } catch (err) {
    console.error('Create renewal error:', err);
    // SECURITY: this bypassed the global error handler's NODE_ENV gate
    // (server/index.js) and returned raw err.message straight to the client
    // in production — e.g. a Postgres constraint violation naming the exact
    // column/table, letting an attacker probe schema via malformed payloads.
    res.status(500).json({ error: process.env.NODE_ENV !== 'production' ? err.message : 'Failed to create renewal.' });
  }
});

// Full Export (ZIP archive of CSVs including renewals, users without secrets, and audit log)
// Accessible even if tenant is suspended (data portability guarantee)
router.get('/export-all', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  try {
    const tenantId = req.user.tenantId || req.tenant?.id;

    // Helper to escape CSV cell
    const csvEscape = (val) => {
      if (val === null || val === undefined) return '';
      const str = String(val);
      if (str.includes(',') || str.includes('"') || str.includes('\n')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    // 1. Export Renewals
    const { rows: renewals } = await db.query(
      `SELECT unique_id, client_name, service, renewal_date, value, status, 
              renewal_confirmation, owner, client_email, contact_number, product, vendor, 
              plan_period, plan_duration, quantity, purchase_cost, total_purchase_cost,
              sales_cost, total_sales_cost, profit, created_at
       FROM renewals 
       WHERE tenant_id = $1 AND is_deleted = false 
       ORDER BY id ASC`,
      [tenantId]
    );

    const renewalHeaders = ['Unique ID', 'Client Name', 'Service', 'Renewal Date', 'Value', 'Status', 'Confirmation', 'Owner', 'Client Email', 'Contact Number', 'Product', 'Vendor', 'Plan Period', 'Plan Duration', 'Quantity', 'Purchase Cost', 'Total Purchase Cost', 'Sales Cost', 'Total Sales Cost', 'Profit', 'Created At'];
    const renewalCsvRows = [renewalHeaders.join(',')];
    for (const r of renewals) {
      renewalCsvRows.push([
        csvEscape(r.unique_id), csvEscape(r.client_name), csvEscape(r.service),
        csvEscape(r.renewal_date ? new Date(r.renewal_date).toISOString().split('T')[0] : ''),
        csvEscape(r.value), csvEscape(r.status), csvEscape(r.renewal_confirmation),
        csvEscape(r.owner), csvEscape(r.client_email), csvEscape(r.contact_number),
        csvEscape(r.product), csvEscape(r.vendor), csvEscape(r.plan_period),
        csvEscape(r.plan_duration), csvEscape(r.quantity), csvEscape(r.purchase_cost),
        csvEscape(r.total_purchase_cost), csvEscape(r.sales_cost), csvEscape(r.total_sales_cost),
        csvEscape(r.profit), csvEscape(r.created_at ? new Date(r.created_at).toISOString() : '')
      ].join(','));
    }

    // 2. Export Users (WITHOUT password_hash or otp_secret)
    const { rows: users } = await db.query(
      `SELECT u.id, u.email, u.full_name, u.role, u.is_active, u.created_at, d.name as department_name
       FROM users u
       LEFT JOIN departments d ON d.id = u.department_id
       WHERE u.tenant_id = $1
       ORDER BY u.created_at ASC`,
      [tenantId]
    );

    const userHeaders = ['ID', 'Email', 'Full Name', 'Role', 'Department', 'Is Active', 'Created At'];
    const userCsvRows = [userHeaders.join(',')];
    for (const u of users) {
      userCsvRows.push([
        csvEscape(u.id), csvEscape(u.email), csvEscape(u.full_name),
        csvEscape(u.role), csvEscape(u.department_name || ''),
        csvEscape(u.is_active), csvEscape(u.created_at ? new Date(u.created_at).toISOString() : '')
      ].join(','));
    }

    // 3. Export Audit Logs
    const { rows: auditLogs } = await db.query(
      `SELECT a.id, a.action, a.entity_type, a.entity_id, a.details, a.created_at, u.email as user_email
       FROM activity_logs a
       LEFT JOIN users u ON u.id = a.user_id
       WHERE a.tenant_id = $1
       ORDER BY a.created_at DESC LIMIT 5000`,
      [tenantId]
    ).catch(() => ({ rows: [] }));

    const auditHeaders = ['ID', 'User', 'Action', 'Entity Type', 'Entity ID', 'Details', 'Timestamp'];
    const auditCsvRows = [auditHeaders.join(',')];
    for (const a of auditLogs) {
      auditCsvRows.push([
        csvEscape(a.id), csvEscape(a.user_email || 'system'),
        csvEscape(a.action), csvEscape(a.entity_type), csvEscape(a.entity_id),
        csvEscape(a.details), csvEscape(a.created_at ? new Date(a.created_at).toISOString() : '')
      ].join(','));
    }

    // Create standard ZIP archive
    const zipBuffer = createZip({
      'renewals.csv': renewalCsvRows.join('\n'),
      'users.csv': userCsvRows.join('\n'),
      'audit_log.csv': auditCsvRows.join('\n')
    });

    // Record in activity_logs
    try {
      await db.query(
        `INSERT INTO activity_logs (tenant_id, user_id, action, entity_type, details)
         VALUES ($1, $2, 'export', 'tenant_data', 'Full tenant data export requested and generated.')`,
        [tenantId, req.user.id]
      );
    } catch {}

    const exportFilename = `rmt_export_${new Date().toISOString().split('T')[0]}.zip`;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${exportFilename}"`);
    res.send(zipBuffer);
  } catch (err) {
    console.error('Export-all error:', err);
    res.status(500).json({ error: 'Failed to generate export archive.' });
  }
});

// Bulk Import renewals from CSV JSON (with dry-run, duplicate detection, and skip-errors support)
router.post('/import', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  const client = await db.connect();
  try {
    const { records, dry_run = false, skip_errors = false } = req.body;
    if (!records || !Array.isArray(records) || records.length === 0) {
      return res.status(400).json({ error: 'No records provided for import.' });
    }
    if (records.length > 1000) {
      return res.status(400).json({ error: 'Cannot import more than 1000 records in a single batch.' });
    }

    const importScope = await resolveScopeForCreate(req, res, req.body.department_id, req.body.category_id);
    if (!importScope) return;

    const tenantId = req.user?.tenantId || req.tenant?.id;
    const idPrefix = req.tenant?.id_prefix || 'RMT';

    // Duplicate detection map from DB
    const { rows: existingRows } = await client.query(
      `SELECT LOWER(TRIM(client_name)) as client, LOWER(TRIM(COALESCE(NULLIF(product, ''), service))) as prod, renewal_date
       FROM renewals 
       WHERE tenant_id = $1 AND is_deleted = false`,
      [tenantId]
    );

    const existingKeySet = new Set(
      existingRows.map(r => `${r.client}|${r.prod}|${r.renewal_date ? new Date(r.renewal_date).toISOString().split('T')[0] : ''}`)
    );

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const validationErrors = [];
    const validRecords = [];
    const batchKeySet = new Set();
    let duplicateCount = 0;

    for (let i = 0; i < records.length; i++) {
      const rowNum = i + 1;
      const record = records[i];
      const {
        client_name, service, renewal_date, owner,
        client_email, contact_number, reference_id, product
      } = record;

      // Validate required fields
      if (!client_name || !service || !renewal_date || !owner || !client_email || !contact_number) {
        validationErrors.push({
          row: rowNum,
          client: client_name || `Row ${rowNum}`,
          error: 'Client Name, Service, Renewal Date, Owner/Contact Person, Client Email, and Contact Number are required.'
        });
        continue;
      }

      // Length validations
      if ([client_name, service, owner].some(v => String(v).length > 255)) {
        validationErrors.push({
          row: rowNum,
          client: client_name,
          error: 'Client Name, Service, and Contact Person must not exceed 255 characters.'
        });
        continue;
      }
      if (String(client_email).length > 255 || (record.sales_email && String(record.sales_email).length > 255)) {
        validationErrors.push({
          row: rowNum,
          client: client_name,
          error: 'Email fields must not exceed 255 characters.'
        });
        continue;
      }

      // Date validation
      const rDate = new Date(renewal_date);
      if (isNaN(rDate.getTime())) {
        validationErrors.push({
          row: rowNum,
          client: client_name,
          error: `Invalid date format: ${renewal_date}`
        });
        continue;
      }

      // Duplicate detection (client + product/service + date)
      const dateStr = rDate.toISOString().split('T')[0];
      const dupKey = `${String(client_name).toLowerCase().trim()}|${String(product || service).toLowerCase().trim()}|${dateStr}`;
      const isDuplicate = existingKeySet.has(dupKey) || batchKeySet.has(dupKey);
      if (isDuplicate) {
        duplicateCount++;
        validationErrors.push({
          row: rowNum,
          client: client_name,
          error: `Duplicate renewal detected for ${client_name} - ${product || service} on ${dateStr}`,
          isDuplicate: true
        });
        continue;
      }

      batchKeySet.add(dupKey);
      validRecords.push({ ...record, parsedDate: rDate, cleanDateStr: dateStr });
    }

    // ─── DRY RUN MODE ──────────────────────────────────────────────────────────
    if (dry_run) {
      // Check plan limits for potential valid count
      let planLimitExceeded = false;
      let planLimitMessage = null;
      try {
        await assertWithinPlan(client, tenantId, 'renewal', validRecords.length);
      } catch (planErr) {
        if (planErr.code === 'PLAN_LIMIT') {
          planLimitExceeded = true;
          planLimitMessage = `Plan limit of ${planErr.limit} active renewals would be exceeded (currently ${planErr.used} used, ${validRecords.length} requested).`;
        }
      }

      return res.json({
        dry_run: true,
        total: records.length,
        valid_count: validRecords.length,
        error_count: validationErrors.length,
        duplicate_count: duplicateCount,
        plan_limit_ok: !planLimitExceeded,
        plan_limit_message: planLimitMessage,
        errors: validationErrors,
        preview: validRecords.slice(0, 10).map(r => ({
          client_name: r.client_name,
          service: r.service,
          renewal_date: r.cleanDateStr,
          value: r.value,
          owner: r.owner
        }))
      });
    }

    // ─── REAL IMPORT MODE ──────────────────────────────────────────────────────
    if (!skip_errors && validationErrors.length > 0) {
      return res.status(400).json({
        error: `Import failed with ${validationErrors.length} validation/duplicate error(s). Use skip_errors=true or dry_run=true to inspect.`,
        error_count: validationErrors.length,
        errors: validationErrors
      });
    }

    if (validRecords.length === 0) {
      return res.status(400).json({
        error: 'No valid records to import.',
        error_count: validationErrors.length,
        errors: validationErrors
      });
    }

    await client.query('BEGIN');

    // Plan limit enforcement
    try {
      await assertWithinPlan(client, tenantId, 'renewal', validRecords.length);
    } catch (planErr) {
      await client.query('ROLLBACK');
      if (planErr.code === 'PLAN_LIMIT') {
        return res.status(402).json({
          code: 'PLAN_LIMIT',
          resource: planErr.resource,
          limit: planErr.limit,
          used: planErr.used,
          requested: planErr.requested,
          message: `Importing ${validRecords.length} records would exceed your plan limit of ${planErr.limit} active renewals.`,
          upgradeUrl: '/billing',
        });
      }
      throw planErr;
    }

    const batchIds = await getNextRenewalIdsBatch(tenantId, validRecords.length, idPrefix);
    const importedIds = [];

    for (let i = 0; i < validRecords.length; i++) {
      const record = validRecords[i];
      const {
        client_name, service, cleanDateStr, value,
        owner, client_email, sales_email, contact_number,
        reference_id, invoice_number, renewal_confirmation,
        plan_period, plan_duration,
        product, vendor, description, entity,
        quantity, purchase_cost, sales_cost, quotation_number
      } = record;

      const rDate = record.parsedDate;
      const daysLeft = Math.ceil((rDate - today) / (1000 * 60 * 60 * 24));
      let computedStatus = daysLeft < 0 ? 'Expired' : daysLeft <= 30 ? 'Pending Renewal' : 'Active';
      let insertValue = parseFloat(value) || 0;
      let insertDate = cleanDateStr;
      const confVal = renewal_confirmation || 'pending';

      if (confVal === 'service_discontinued') {
        computedStatus = '-';
        insertValue = 0;
        insertDate = null;
      }

      const unique_id = batchIds[i];
      const finImport = computeRenewalFinancials({ quantity, purchase_cost, sales_cost });
      const flags = getEmailFlags(insertDate);

      const { rows: result } = await client.query(`
        INSERT INTO renewals (
          unique_id, client_name, service, renewal_date, value,
          owner, client_email, sales_email, contact_number, reference_id,
          invoice_number, status, renewal_confirmation, locked, created_by,
          plan_period, plan_duration,
          product, vendor, description, entity,
          quantity, purchase_cost, total_purchase_cost,
          sales_cost, total_sales_cost, profit,
          day_30_sent, day_20_sent, day_15_sent, day_10_sent,
          day_5_sent, day_3_sent, day_0_sent, sales_15_sent, sales_5_sent, sales_3_sent, quotation_number,
          department_id, category_id, tenant_id
        )
        VALUES (
          $1,  $2,  $3,  $4,  $5,
          $6,  $7,  $8,  $9,  $10,
          $11, $12, $13, 1,   $14,
          $15, $16,
          $17, $18, $19, $20,
          $21, $22, $23,
          $24, $25, $26,
          $27, $28, $29, $30, $31, $32, $33, $34, $35, $36, $37, $38, $39, $40
        )
        RETURNING id
      `, [
        unique_id, client_name, service, insertDate, insertValue,
        owner, client_email, (sales_email || '').toLowerCase().trim(), contact_number || '', reference_id || '',
        invoice_number || '', computedStatus, confVal, req.user.id,
        normalizePlanPeriod(plan_period), parseInt(plan_duration) || 1,
        product || '', vendor || '', description || '', (entity || '').trim().toUpperCase(),
        finImport.quantity, finImport.purchase_cost, finImport.total_purchase_cost,
        finImport.sales_cost, finImport.total_sales_cost, finImport.profit,
        flags.day_30_sent, flags.day_20_sent, flags.day_15_sent, flags.day_10_sent,
        flags.day_5_sent, flags.day_3_sent, flags.day_0_sent, flags.sales_15_sent, flags.sales_5_sent, flags.sales_3_sent,
        quotation_number || '', importScope.department_id, importScope.category_id, tenantId
      ]);

      importedIds.push(result[0].id);
    }

    await client.query('COMMIT');
    broadcastEvent('renewals_updated', null);

    res.json({
      message: `Successfully imported ${importedIds.length} records${validationErrors.length > 0 ? ` (${validationErrors.length} errors/duplicates skipped)` : ''}.`,
      count: importedIds.length,
      total: records.length,
      error_count: validationErrors.length,
      errors: validationErrors
    });

    const { recalculateUsage } = await import('../services/planService.js');
    recalculateUsage(tenantId).catch(e => console.error('[recalculateUsage]', e));
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('CSV import error:', err);
    res.status(500).json({ error: process.env.NODE_ENV !== 'production' ? err.message : 'Failed to import CSV records.' });
  } finally {
    client.release();
  }
});


// Renew client
router.put('/:id/renew', authenticateToken, requireRole('super_admin', 'dept_admin', 'user'), async (req, res) => {
  try {
    const { rows } = await db.query('SELECT * FROM renewals WHERE id = $1', [req.params.id]);
    const renewal = rows[0];
    if (!renewal) return res.status(404).json({ error: 'Renewal not found.' });
    if (!assertRenewalOwnership(renewal, req, res)) return;

    const { renewal_date, service, value, status } = req.body;

    if (!renewal_date) {
      return res.status(400).json({ error: 'New renewal date is required.' });
    }

    const previousData = JSON.stringify({
      renewal_date: renewal.renewal_date,
      service: renewal.service,
      value: renewal.value,
      status: renewal.status,
    });

    const flags = getEmailFlags(renewal_date);
    await db.query(`
      UPDATE renewals SET
        renewal_date = $1,
        service = COALESCE($2, service),
        value = COALESCE($3, value),
        status = COALESCE($4, 'Active'),
        renewal_confirmation = 'renewed',
        follow_up_status = 'Completed',
        day_30_sent = $5,
        day_20_sent = $6,
        day_15_sent = $7,
        day_10_sent = $8,
        day_5_sent = $9,
        day_3_sent = $10,
        day_0_sent = $11,
        sales_15_sent = $12,
        sales_5_sent = $13,
        sales_3_sent = $14,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $15
    `, [
      renewal_date, service || null, value || null, status || null,
      flags.day_30_sent, flags.day_20_sent, flags.day_15_sent, flags.day_10_sent, flags.day_5_sent, flags.day_3_sent, flags.day_0_sent, flags.sales_15_sent, flags.sales_5_sent, flags.sales_3_sent,
      req.params.id
    ]);

    // Permanent record of the cycle that just finished (the contract row now describes the NEXT cycle)
    try {
      await db.query(`
        INSERT INTO renewal_outcomes (tenant_id, renewal_id, unique_id, client_name, service, vendor, owner, department_id, cycle_date, value, profit, total_sales_cost,
                                      invoice_value, payment_amount, invoice_sent_date, payment_received_date, outcome, new_renewal_date, source, recorded_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'renewed',$17,'renew_action',$18)
        ON CONFLICT DO NOTHING`,
        [renewal.tenant_id, renewal.id, renewal.unique_id, renewal.client_name, renewal.service, renewal.vendor, renewal.owner, renewal.department_id,
          renewal.renewal_date, renewal.value, renewal.profit, renewal.total_sales_cost, renewal.invoice_value, renewal.payment_amount,
          renewal.invoice_sent_date, renewal.payment_received_date, renewal_date, req.user.id]);
    } catch (ledgerErr) { console.error('[renewal_outcomes] could not record the cycle:', ledgerErr.message); }

    await db.query(`
      INSERT INTO renewal_history (renewal_id, action, previous_data, new_data, performed_by)
      VALUES ($1, 'renewed', $2, $3, $4)
    `, [
      req.params.id,
      previousData,
      JSON.stringify({ renewal_date, service: service || renewal.service, value: value || renewal.value, status: status || 'Active' }),
      req.user.id
    ]);

    await db.query(`
      INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
      VALUES ($1, 'renew', 'renewal', $2, $3)
    `, [req.user.id, renewal.unique_id, `Renewed ${renewal.client_name} - ${renewal.service}. New date: ${renewal_date}`]);

    await db.query(`
      INSERT INTO notifications (role, title, message, type)
      VALUES ('sales', 'Client Renewed', $1, 'success')
    `, [`${renewal.client_name} has renewed ${renewal.service}. New renewal date: ${renewal_date}`]);

    sendCliqNotification(`✅ *Client Renewed*\n*Client ID:* ${renewal.unique_id}\n*Client:* ${renewal.client_name}\n*Service:* ${renewal.service}\n*New Renewal Date:* ${new Date(renewal_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}`)
      .catch(err => console.error('Cliq notification failed (non-blocking):', err.message));

    const { rows: updatedRows } = await db.query('SELECT * FROM renewals WHERE id = $1', [req.params.id]);
    broadcastEvent('renewals_updated', updatedRows[0]);

    // Trigger scheduler to send emails/notifications for the renewed client immediately
    const { processRenewals } = await import('../services/scheduler.js');
    setTimeout(() => processRenewals().catch(err => console.error('Scheduler auto-run error (non-blocking):', err)), 1000);

    res.json(updatedRows[0]);
  } catch (err) {
    console.error('Renew error:', err);
    res.status(500).json({ error: 'Failed to renew client.' });
  }
});

// Update follow-up
router.put('/:id/follow-up', authenticateToken, requireRole('super_admin', 'dept_admin', 'user'), async (req, res) => {
  try {
    const { follow_up_status, follow_up_remarks } = req.body;
    const { rows } = await db.query('SELECT * FROM renewals WHERE id = $1', [req.params.id]);
    const renewal = rows[0];
    if (!renewal) return res.status(404).json({ error: 'Renewal not found.' });
    if (!assertRenewalOwnership(renewal, req, res)) return;

    await db.query(`
      UPDATE renewals SET follow_up_status = $1, follow_up_remarks = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3
    `, [follow_up_status || '', follow_up_remarks || '', req.params.id]);

    await db.query(`
      INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
      VALUES ($1, 'follow_up', 'renewal', $2, $3)
    `, [req.user.id, renewal.unique_id, `Updated follow-up for ${renewal.client_name}: ${follow_up_status}`]);

    const { rows: updatedRows } = await db.query('SELECT * FROM renewals WHERE id = $1', [req.params.id]);
    broadcastEvent('renewals_updated', updatedRows[0]);
    res.json(updatedRows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update follow-up.' });
  }
});

// Edit renewal basic details
router.put('/:id', authenticateToken, requireRole('super_admin', 'dept_admin', 'user'), async (req, res) => {
  try {
    const { 
      client_name, service, renewal_date, value, owner, client_email, sales_email, contact_number, reference_id, plan_period, plan_duration, expiry_reason, invoice_number, quotation_number,
      product, description, quantity, purchase_cost, total_purchase_cost, sales_cost, total_sales_cost, profit, vendor, entity,
      department_id: bodyDepartmentId, category_id: bodyCategoryId,
      contact_person, client_address
    } = req.body;
    const { rows } = await db.query('SELECT * FROM renewals WHERE id = $1', [req.params.id]);
    const renewal = rows[0];

    if (!renewal) return res.status(404).json({ error: 'Renewal not found.' });
    if (!assertRenewalOwnership(renewal, req, res)) return;

    // D-15: Configurable required fields for update (Section 4.5)
    const configuredRequired = Array.isArray(req.tenant?.required_renewal_fields)
      ? req.tenant.required_renewal_fields
      : ['client_name', 'service', 'client_email'];

    const fieldAliasMap = {
      client: 'client_name',
      category_id: 'service',
      service_id: 'service',
      contact_person: 'owner',
      invoice_no: 'invoice_number',
    };

    const isDiscontinued = renewal.status === '-' || req.body.status === '-';

    const missingFields = configuredRequired.filter(field => {
      if (field === 'renewal_date' && isDiscontinued) return false;
      const actualKey = fieldAliasMap[field] || field;
      const val = req.body[actualKey];
      return val === undefined || val === null || String(val).trim() === '';
    });

    if (missingFields.length > 0) {
      return res.status(400).json({
        error: `Required renewal fields missing: ${missingFields.join(', ')}.`,
        missingFields
      });
    }

    // SECURITY: Enforce max length on text fields to prevent DB truncation/overflow
    if ([client_name, service, owner].some(v => v && v.length > 255)) {
      return res.status(400).json({ error: 'Client Name, Service, and Contact Person must not exceed 255 characters.' });
    }
    if (client_email && client_email.length > 255 || (sales_email && sales_email.length > 255)) {
      return res.status(400).json({ error: 'Email fields must not exceed 255 characters.' });
    }
    if (contact_number && contact_number.length > 50) {
      return res.status(400).json({ error: 'Contact number must not exceed 50 characters.' });
    }
    if (reference_id && reference_id.length > 100) {
      return res.status(400).json({ error: 'Reference ID must not exceed 100 characters.' });
    }

    if (!isDiscontinued && (!renewal_date || value === undefined || value === null)) {
      return res.status(400).json({ error: 'Renewal Date and Contract Value are required.' });
    }

    let computedStatus = '-';
    let computedRenewalDate = renewal_date || null;
    let computedRenewalConfirmation = renewal.renewal_confirmation;
    if (computedRenewalDate) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const rDate = new Date(computedRenewalDate);
      rDate.setHours(0, 0, 0, 0);
      const daysLeft = Math.ceil((rDate - today) / (1000 * 60 * 60 * 24));
      computedStatus = daysLeft < 0 ? 'Expired' : daysLeft <= 30 ? 'Pending Renewal' : 'Active';
      
      if (daysLeft > 30) {
        computedRenewalConfirmation = 'renewed';
      } else if (daysLeft <= 30 && computedRenewalConfirmation === 'renewed') {
        computedRenewalConfirmation = 'pending';
      }
    }

    const finalExpiryReason = computedStatus === 'Expired' ? (expiry_reason !== undefined ? expiry_reason : renewal.expiry_reason) : null;

    const previousData = JSON.stringify({
      client_name: renewal.client_name,
      service: renewal.service,
      renewal_date: renewal.renewal_date,
      value: renewal.value,
      owner: renewal.owner,
      client_email: renewal.client_email,
      sales_email: renewal.sales_email,
      contact_number: renewal.contact_number,
      contact_person: renewal.contact_person,
      client_address: renewal.client_address,
      reference_id: renewal.reference_id,
      status: renewal.status,
      plan_period: renewal.plan_period,
      plan_duration: renewal.plan_duration,
      invoice_number: renewal.invoice_number,
      product: renewal.product,
      description: renewal.description,
      quantity: renewal.quantity,
      purchase_cost: renewal.purchase_cost,
      total_purchase_cost: renewal.total_purchase_cost,
      sales_cost: renewal.sales_cost,
      total_sales_cost: renewal.total_sales_cost,
      profit: renewal.profit,
      vendor: renewal.vendor,
      entity: renewal.entity
    });

    // Check if renewal_date has changed
    const oldDate = renewal.renewal_date ? new Date(renewal.renewal_date).toISOString().split('T')[0] : null;
    const newDate = computedRenewalDate ? new Date(computedRenewalDate).toISOString().split('T')[0] : null;
    const dateChanged = oldDate !== newDate;

    const finalSalesEmail = (sales_email || '').toLowerCase().trim();

    let updateDeptId = renewal.department_id;
    let updateCatId = renewal.category_id;
    if (req.user.role === 'super_admin' && bodyDepartmentId && bodyCategoryId) {
      const pDept = parseInt(bodyDepartmentId, 10);
      const pCat = parseInt(bodyCategoryId, 10);
      if (pDept && pCat) {
        const { rows: chk } = await db.query('SELECT id FROM categories WHERE id = $1 AND department_id = $2 AND is_active = TRUE', [pCat, pDept]);
        if (chk.length > 0) {
          updateDeptId = pDept;
          updateCatId = pCat;
        }
      }
    }

    const finUpdate = computeRenewalFinancials({ quantity, purchase_cost, sales_cost });
    const normalizedPlanPeriod = normalizePlanPeriod(plan_period || renewal.plan_period);

    await db.query(`
      UPDATE renewals SET 
        client_name = $1, service = $2, renewal_date = $3, value = $4, 
        owner = $5, client_email = $6, sales_email = $7, contact_number = $8, reference_id = $9, status = $10, edit_status = NULL, edit_reason = $11, plan_period = $12, renewal_confirmation = $13, expiry_reason = $14, invoice_number = $15, plan_duration = $16,
        product = $17, description = $18, quantity = $19, purchase_cost = $20, total_purchase_cost = $21, sales_cost = $22, total_sales_cost = $23, profit = $24, vendor = $25, entity = $26, quotation_number = $27,
        department_id = $28, category_id = $29,
        contact_person = $30, client_address = $31,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $32
    `, [
      client_name, service, computedRenewalDate, value || 0, owner, client_email, finalSalesEmail, contact_number || '', reference_id || '', computedStatus, req.body.reason || null, normalizedPlanPeriod, computedRenewalConfirmation, finalExpiryReason, invoice_number, parseInt(plan_duration) || 1,
      product || '', description || '', finUpdate.quantity, finUpdate.purchase_cost, finUpdate.total_purchase_cost, finUpdate.sales_cost, finUpdate.total_sales_cost, finUpdate.profit, vendor || '', (entity || '').trim().toUpperCase(), quotation_number || '',
      updateDeptId, updateCatId,
      contact_person !== undefined ? (String(contact_person || '').trim() || null) : renewal.contact_person,
      client_address !== undefined ? (String(client_address || '').trim() || null) : renewal.client_address,
      req.params.id
    ]);

    // If renewal date changed, recalculate email flags
    if (dateChanged) {
      if (!computedRenewalDate) {
        // Reset all email flags if date becomes null
        await db.query(`
          UPDATE renewals SET 
            day_30_sent = 'No', day_20_sent = 'No', day_15_sent = 'No',
            day_10_sent = 'No', day_5_sent = 'No', day_3_sent = 'No', day_0_sent = 'No'
          WHERE id = $1
        `, [req.params.id]);
      } else {
        // When recalculating flags on date change, only allow transitions from 'No' to 'Yes'.
        // Already-sent flags must NOT be reset to 'No' to prevent duplicate email sends.
        const flags = getEmailFlags(computedRenewalDate);

        await db.query(`
          UPDATE renewals SET 
            day_30_sent = $1,
            day_20_sent = $2,
            day_15_sent = $3,
            day_10_sent = $4,
            day_5_sent = $5,
            day_3_sent = $6,
            day_0_sent = $7,
            sales_15_sent = $8,
            sales_5_sent = $9,
            sales_3_sent = $10
          WHERE id = $11
        `, [
          flags.day_30_sent, flags.day_20_sent, flags.day_15_sent, 
          flags.day_10_sent, flags.day_5_sent, flags.day_3_sent, flags.day_0_sent,
          flags.sales_15_sent, flags.sales_5_sent, flags.sales_3_sent,
          req.params.id
        ]);

        const daysLeft = computedRenewalDate ? Math.ceil((new Date(computedRenewalDate).setHours(0,0,0,0) - new Date().setHours(0,0,0,0)) / (1000 * 60 * 60 * 24)) : 'N/A';
        console.log(`📅 Renewal date changed for ${client_name}: ${oldDate} → ${newDate} (${daysLeft} days left). Email flags recalculated.`);
      }
    }

    await db.query(`
      INSERT INTO renewal_history (renewal_id, action, previous_data, new_data, performed_by)
      VALUES ($1, 'edited', $2, $3, $4)
    `, [
      req.params.id, 
      previousData, 
      JSON.stringify({ 
        client_name, service, renewal_date, value, owner, client_email, sales_email, contact_number, reference_id, status: computedStatus, reason: req.body.reason, plan_period: normalizedPlanPeriod, plan_duration: parseInt(plan_duration) || 1, invoice_number,
        product, description, quantity: finUpdate.quantity, purchase_cost: finUpdate.purchase_cost, total_purchase_cost: finUpdate.total_purchase_cost, sales_cost: finUpdate.sales_cost, total_sales_cost: finUpdate.total_sales_cost, profit: finUpdate.profit, vendor, entity,
        contact_person: contact_person !== undefined ? contact_person : renewal.contact_person,
        client_address: client_address !== undefined ? client_address : renewal.client_address
      }), 
      req.user.id
    ]);

    if (computedStatus === 'Expired' && renewal.status !== 'Expired') {
      await db.query(`
        INSERT INTO notifications (role, title, message, type)
        VALUES ('sales', 'Renewal Expired - Reason Required', $1, 'error')
      `, [`${client_name}'s ${service} renewal has expired. Please provide a reason for the expiry.`]);

      await sendCliqNotification(`❌ *Renewal Expired*\n*Client:* ${client_name}\n*Service:* ${service}\nClient renewal is expired. Update the reason in RMT application.`, true);

        try {
          const { rows: admins } = await db.query(`SELECT email FROM users WHERE role IN ('super_admin','dept_admin') AND is_active = true`);
          const { rows: salesUsers } = await db.query(`SELECT email FROM users WHERE role = 'user' AND is_active = true`);
          
          const adminEmailsList = admins.map(a => a.email).filter(Boolean);
          const salesEmailsList = salesUsers.map(s => s.email).filter(Boolean);
          
          const salesEmailsStr = salesEmailsList.join(',') || 'renewals@sidcorptech.net';
          const adminEmailsStr = adminEmailsList.join(',') || 'renewals@sidcorptech.net';

          const tpl = renewalExpiredAdminEmail({
            clientName: client_name, service, uniqueId: renewal.unique_id,
            renewalDate: new Date(renewal_date || renewal.renewal_date).toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' }),
            owner: owner || renewal.owner,
            secondaryEmail: sales_email || renewal.sales_email,
          });
          const emailResult = await sendEmail({ to: adminEmailsStr, cc: salesEmailsStr, subject: tpl.subject, html: tpl.html });
          await db.query(`
            INSERT INTO email_logs (renewal_id, client_name, service, recipient_email, recipient_type, email_type, subject, status, error_message)
            VALUES ($1, $2, $3, $4, 'admin', 'renewal_expired', $5, $6, $7)
          `, [renewal.id, client_name, service, adminEmailsStr, tpl.subject, emailResult.success ? 'sent' : 'failed', emailResult.error || null]);
        } catch (e) { console.error('Expiry admin email (edit) failed:', e.message); }
    }

    await db.query(`
      INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
      VALUES ($1, 'edit', 'renewal', $2, $3)
    `, [req.user.id, renewal.unique_id, `Edited renewal details for ${client_name}. Reason: ${req.body.reason || 'Not provided'}`]);

    const editActorRole = roleDisplayLabel(req.user.role);
    await notifyAdminAndSales(
      'Renewal Details Updated',
      `Renewal details updated for client "${client_name}" (${service}) by ${editActorRole.toLowerCase()} team. Reason: ${req.body.reason || 'Not provided'}.`,
      'info',
      `/renewals?search=${renewal.unique_id}`
    );

    // Send Zoho Cliq notifications to both sales and finance channels
    try {
      const formattedDate = computedRenewalDate 
        ? new Date(computedRenewalDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
        : '-';
      const formattedValue = value !== undefined && value !== null
        ? `₹${parseFloat(value).toLocaleString('en-IN')}`
        : '-';
      const actorRole = roleDisplayLabel(req.user.role);

      const cliqMessage = `📝 *Renewal Details Updated*\n` +
        `*Client ID:* ${renewal.unique_id}\n` +
        `*Client:* ${client_name}\n` +
        `*Service:* ${service}\n` +
        `*Renewal Date:* ${formattedDate}\n` +
        `*Value:* ${formattedValue}\n` +
        `*Updated By:* ${req.user.fullName || 'User'} (${actorRole} Team)\n` +
        `*Reason for Update:* ${req.body.reason || 'Not provided'}`;

      await sendCliqNotification(cliqMessage, false); // Finance channel
      await sendCliqNotification(cliqMessage, true);  // Sales channel
    } catch (cliqErr) {
      console.error('Failed to send edit cliq notifications:', cliqErr);
    }

    // If date changed, trigger scheduler to process emails/flags for the new date immediately
    if (dateChanged) {
      try {
        const { processRenewals } = await import('../services/scheduler.js');
        await processRenewals();
      } catch (err) {
        console.error('Scheduler auto-run error:', err);
      }
    }

    const { rows: updatedRows } = await db.query('SELECT * FROM renewals WHERE id = $1', [req.params.id]);
    broadcastEvent('renewals_updated', updatedRows[0]);
    res.json(sanitizeRenewalForUser(updatedRows[0], req.user, req.tenant));
  } catch (err) {
    console.error('Edit error:', err);
    res.status(500).json({ error: 'Failed to edit renewal.' });
  }
});

// Sales & Admin: Update product cost fields and quotation_number
router.patch('/:id/product-costs', authenticateToken, requireRole('super_admin', 'dept_admin', 'user'), async (req, res) => {
  if (req.user.role === 'user' && !canViewCostAndMargin(req.user, req.tenant)) {
    return res.status(403).json({ error: 'Forbidden: You do not have permission to view or modify purchase cost and margin.' });
  }
  try {
    const { quantity, purchase_cost, total_purchase_cost, sales_cost, total_sales_cost, profit, quotation_number } = req.body;
    const { rows } = await db.query('SELECT * FROM renewals WHERE id = $1', [req.params.id]);
    const renewal = rows[0];
    if (!renewal) return res.status(404).json({ error: 'Renewal not found.' });
    if (!assertRenewalOwnership(renewal, req, res)) return;

    const previousData = JSON.stringify({
      quantity: renewal.quantity,
      purchase_cost: renewal.purchase_cost,
      total_purchase_cost: renewal.total_purchase_cost,
      sales_cost: renewal.sales_cost,
      total_sales_cost: renewal.total_sales_cost,
      profit: renewal.profit,
      quotation_number: renewal.quotation_number,
    });

    const finCost = computeRenewalFinancials({ quantity, purchase_cost, sales_cost });

    await db.query(`
      UPDATE renewals SET
        quantity = $1, purchase_cost = $2, total_purchase_cost = $3,
        sales_cost = $4, total_sales_cost = $5, profit = $6,
        quotation_number = COALESCE($7, quotation_number),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $8
    `, [
      finCost.quantity,
      finCost.purchase_cost,
      finCost.total_purchase_cost,
      finCost.sales_cost,
      finCost.total_sales_cost,
      finCost.profit,
      quotation_number !== undefined ? (quotation_number || '') : renewal.quotation_number,
      req.params.id,
    ]);

    await db.query(`
      INSERT INTO renewal_history (renewal_id, action, previous_data, new_data, performed_by)
      VALUES ($1, 'edited', $2, $3, $4)
    `, [
      req.params.id,
      previousData,
      JSON.stringify({ quantity, purchase_cost, total_purchase_cost, sales_cost, total_sales_cost, profit, quotation_number }),
      req.user.id,
    ]);

    await db.query(`
      INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
      VALUES ($1, 'edit', 'renewal', $2, $3)
    `, [req.user.id, renewal.unique_id, `Updated cost and quotation details for ${renewal.client_name}`]);

    const { rows: updatedRows } = await db.query('SELECT * FROM renewals WHERE id = $1', [req.params.id]);
    broadcastEvent('renewals_updated', updatedRows[0]);
    res.json(updatedRows[0]);
  } catch (err) {
    console.error('Product cost patch error:', err);
    res.status(500).json({ error: 'Failed to update details.' });
  }
});

// Delete multiple renewals (move to trash table)

router.post('/delete-batch', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  const { ids } = req.body;
  if (!Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: 'No IDs provided.' });
  }

  try {
    const allowedIds = await filterIdsByOwnership(ids, req);
    for (const id of allowedIds) {
      const { rows } = await db.query('SELECT * FROM renewals WHERE id = $1', [id]);
      const renewal = rows[0];
      if (!renewal) continue;

      // Move to trash_renewals table
      await db.query(`
        INSERT INTO trash_renewals (
          original_id, unique_id, client_name, service, renewal_date, value, owner, client_email, sales_email, status,
          locked, follow_up_status, follow_up_remarks, day_30_sent, day_20_sent, day_15_sent, day_10_sent,
          day_5_sent, day_3_sent, day_0_sent, sales_15_sent, sales_5_sent, created_by, created_at, updated_at,
          edit_status, edit_reason, expiry_reason, renewal_confirmation, contact_number, reference_id, invoice_status,
          invoice_number, invoice_value, invoice_sent_date, payment_status, payment_amount, payment_received_date, quotation_number, invoice_type,
          department_id, category_id, tenant_id
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
          $11, $12, $13, $14, $15, $16, $17,
          $18, $19, $20, $21, $22, $23, $24,
          $25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $35, $36, $37, $38, $39, $40,
          $41, $42, $43
        )
      `, [
        renewal.id, renewal.unique_id, renewal.client_name, renewal.service, renewal.renewal_date, renewal.value, renewal.owner, renewal.client_email, renewal.sales_email, renewal.status,
        renewal.locked, renewal.follow_up_status, renewal.follow_up_remarks, renewal.day_30_sent, renewal.day_20_sent, renewal.day_15_sent, renewal.day_10_sent,
        renewal.day_5_sent, renewal.day_3_sent, renewal.day_0_sent, renewal.sales_15_sent, renewal.sales_5_sent, renewal.created_by, renewal.created_at, renewal.updated_at,
        renewal.edit_status, renewal.edit_reason, renewal.expiry_reason, renewal.renewal_confirmation, renewal.contact_number, renewal.reference_id, renewal.invoice_status,
        renewal.invoice_number, renewal.invoice_value, renewal.invoice_sent_date, renewal.payment_status, renewal.payment_amount, renewal.payment_received_date, renewal.quotation_number || '',
        renewal.invoice_type || 'Invoice', renewal.department_id, renewal.category_id, renewal.tenant_id
      ]);

      // Delete from renewals table
      await db.query('DELETE FROM renewals WHERE id = $1', [id]);

      await db.query(`
        INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
        VALUES ($1, 'delete_soft', 'renewal', $2, $3)
      `, [req.user.id, renewal.unique_id, `Moved renewal to trash: ${renewal.client_name} - ${renewal.service}`]);
    }

    await notifyAdminAndSales(
      'Renewals Deleted',
      `${ids.length} renewals have been moved to trash by ${req.user.role}.`,
      'warning',
      '/trash'
    );

    broadcastEvent('renewals_updated', null);
    res.json({ message: 'Renewals moved to trash successfully.' });
  } catch (err) {
    console.error('Delete batch renewals error:', err);
    res.status(500).json({ error: 'Failed to delete renewals.' });
  }
});

// Delete renewal (move to trash table)
router.delete('/:id', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  try {
    const { rows } = await db.query('SELECT * FROM renewals WHERE id = $1', [req.params.id]);
    const renewal = rows[0];
    if (!renewal) return res.status(404).json({ error: 'Renewal not found.' });
    if (!assertRenewalOwnership(renewal, req, res)) return;

    // Move to trash_renewals table
    await db.query(`
      INSERT INTO trash_renewals (
        original_id, unique_id, client_name, service, renewal_date, value, owner, client_email, sales_email, status,
        locked, follow_up_status, follow_up_remarks, day_30_sent, day_20_sent, day_15_sent, day_10_sent,
        day_5_sent, day_3_sent, day_0_sent, sales_15_sent, sales_5_sent, created_by, created_at, updated_at,
        edit_status, edit_reason, expiry_reason, renewal_confirmation, contact_number, reference_id, invoice_status,
        invoice_number, invoice_value, invoice_sent_date, payment_status, payment_amount, payment_received_date, quotation_number, invoice_type,
        department_id, category_id, tenant_id
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
        $11, $12, $13, $14, $15, $16, $17,
        $18, $19, $20, $21, $22, $23, $24,
        $25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $35, $36, $37, $38, $39, $40,
        $41, $42, $43
      )
    `, [
      renewal.id, renewal.unique_id, renewal.client_name, renewal.service, renewal.renewal_date, renewal.value, renewal.owner, renewal.client_email, renewal.sales_email, renewal.status,
      renewal.locked, renewal.follow_up_status, renewal.follow_up_remarks, renewal.day_30_sent, renewal.day_20_sent, renewal.day_15_sent, renewal.day_10_sent,
      renewal.day_5_sent, renewal.day_3_sent, renewal.day_0_sent, renewal.sales_15_sent, renewal.sales_5_sent, renewal.created_by, renewal.created_at, renewal.updated_at,
      renewal.edit_status, renewal.edit_reason, renewal.expiry_reason, renewal.renewal_confirmation, renewal.contact_number, renewal.reference_id, renewal.invoice_status,
      renewal.invoice_number, renewal.invoice_value, renewal.invoice_sent_date, renewal.payment_status, renewal.payment_amount, renewal.payment_received_date, renewal.quotation_number || '',
      renewal.invoice_type || 'Invoice', renewal.department_id, renewal.category_id, renewal.tenant_id
    ]);

    // Delete from renewals table
    await db.query('DELETE FROM renewals WHERE id = $1', [req.params.id]);

    await db.query(`
      INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
      VALUES ($1, 'delete_soft', 'renewal', $2, $3)
    `, [req.user.id, renewal.unique_id, `Moved renewal to trash: ${renewal.client_name} - ${renewal.service}`]);

    await notifyAdminAndSales(
      'Renewal Deleted',
      `Renewal for client "${renewal.client_name}" (${renewal.service}) has been moved to trash by ${req.user.role}.`,
      'warning',
      '/trash'
    );

    broadcastEvent('renewals_updated', null);
    res.json({ message: 'Renewal moved to trash successfully.' });
  } catch (err) {
    console.error('Delete renewal error:', err);
    res.status(500).json({ error: 'Failed to delete renewal.' });
  }
});

// Get renewal history
router.get('/:id/history', authenticateToken, async (req, res) => {
  try {
    if (!(await fetchAndCheckOwnership(req.params.id, req, res))) return;

    const { rows: history } = await db.query(`
      SELECT rh.*, u.full_name as performed_by_name
      FROM renewal_history rh
      LEFT JOIN users u ON rh.performed_by = u.id
      WHERE rh.renewal_id = $1
      ORDER BY rh.performed_at DESC
    `, [req.params.id]);
    res.json(history);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch history.' });
  }
});

// Request Edit
router.put('/:id/request-edit', authenticateToken, requireRole('user'), async (req, res) => {
  try {
    const { rows } = await db.query('SELECT * FROM renewals WHERE id = $1', [req.params.id]);
    const renewal = rows[0];
    if (!renewal) return res.status(404).json({ error: 'Renewal not found.' });
    if (!assertRenewalOwnership(renewal, req, res)) return;

    await db.query('UPDATE renewals SET edit_status = $1 WHERE id = $2', ['requested', req.params.id]);
    
    await db.query(`
      INSERT INTO notifications (role, title, message, type)
      VALUES ('admin', 'Edit Access Requested', $1, 'info')
    `, [`CST team requested edit access for ${renewal.client_name}`]);

    // Send email notification to all admins with a direct approval link
    const { sendEmail } = await import('../services/emailService.js');
    const { rows: adminUsers } = await db.query("SELECT email FROM users WHERE role IN ('super_admin','dept_admin') AND is_active = true");
    
    // Generate direct email approval token valid for 7 days
    const approveToken = jwt.sign(
      { renewalId: renewal.id, action: 'approve-edit', jti: crypto.randomBytes(16).toString('hex') },
      process.env.JWT_SECRET || '',
      { expiresIn: '7d' }
    );
    const approveUrl = `${process.env.FRONTEND_URL || 'http://localhost:3001'}/api/renewals/${renewal.id}/approve-edit-email?token=${approveToken}`;

    const emailHtml = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
    <body style="margin:0;padding:0;background-color:#f0f4f8;font-family:'Segoe UI',Arial,sans-serif;">
      <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f0f4f8;padding:40px 20px;">
        <tr><td align="center">
          <table width="600" cellpadding="0" cellspacing="0" style="background-color:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08);">
            <tr>
              <td style="background:linear-gradient(135deg,#f59e0b,#d97706);padding:36px 40px;text-align:center;">
                <h1 style="color:#ffffff;margin:0;font-size:24px;font-weight:700;">🔒 Edit Access Requested</h1>
                <p style="color:#ffffffcc;margin:8px 0 0;font-size:14px;">CST Team Request</p>
              </td>
            </tr>
            <tr>
              <td style="padding:40px;">
                <p style="color:#1e293b;font-size:16px;line-height:1.6;margin:0 0 20px;">Dear <strong>Admin</strong>,</p>
                <p style="color:#475569;font-size:15px;line-height:1.7;margin:0 0 24px;">
                  The CST team has requested edit access for the following client:
                </p>
                <div style="background:#f8fafc;border-left:4px solid #f59e0b;border-radius:8px;padding:20px;margin:0 0 24px;">
                  <table width="100%" cellpadding="0" cellspacing="0">
                    <tr><td style="padding:6px 0;color:#64748b;font-size:13px;">Client ID</td><td style="padding:6px 0;color:#1e293b;font-size:14px;font-weight:600;text-align:right;">${escapeHtml(renewal.unique_id)}</td></tr>
                    <tr><td style="padding:6px 0;color:#64748b;font-size:13px;">Client</td><td style="padding:6px 0;color:#1e293b;font-size:14px;font-weight:600;text-align:right;">${escapeHtml(renewal.client_name)}</td></tr>
                    <tr><td style="padding:6px 0;color:#64748b;font-size:13px;">Service</td><td style="padding:6px 0;color:#1e293b;font-size:14px;font-weight:600;text-align:right;">${escapeHtml(renewal.service)}</td></tr>
                    <tr><td style="padding:6px 0;color:#64748b;font-size:13px;">Requested By</td><td style="padding:6px 0;color:#1e293b;font-size:14px;font-weight:600;text-align:right;">CST Team</td></tr>
                  </table>
                </div>
                <div style="text-align:center;margin:30px 0 10px;">
                  <a href="${approveUrl}" style="background-color:#f59e0b;color:#ffffff;padding:12px 28px;text-decoration:none;font-weight:700;border-radius:8px;display:inline-block;box-shadow:0 4px 12px rgba(245,158,11,0.2);">Approve Edit Request</a>
                </div>
                <p style="color:#94a3b8;font-size:13px;margin:32px 0 0;padding-top:20px;border-top:1px solid #e2e8f0;">
                  Regards,<br><strong style="color:#1e293b;">MarsLab Renewals</strong>
                </p>
              </td>
            </tr>
            <tr><td style="background:#f8fafc;padding:20px 40px;text-align:center;"><p style="color:#94a3b8;font-size:12px;margin:0;">Powered by MarsLab Renewal Management System</p></td></tr>
          </table>
        </td></tr>
      </table>
    </body>
    </html>`;

    for (const adminUser of adminUsers) {
      const emailResult = await sendEmail({
        to: adminUser.email,
        subject: `🔒 Edit Access Requested: ${renewal.client_name} — ${renewal.service}`,
        html: emailHtml,
      });
      await db.query(`
        INSERT INTO email_logs (renewal_id, client_name, service, recipient_email, recipient_type, email_type, subject, status, error_message)
        VALUES ($1, $2, $3, $4, 'admin', 'edit_access_request', $5, $6, $7)
      `, [renewal.id, renewal.client_name, renewal.service, adminUser.email, `🔒 Edit Access Requested: ${renewal.client_name} — ${renewal.service}`, emailResult.success ? 'sent' : 'failed', emailResult.error || null]);
    }

    broadcastEvent('renewals_updated', null);
    res.json({ message: 'Edit request sent.' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to request edit.' });
  }
});

// Direct email approval endpoint (no login required, token protected)
router.get('/:id/approve-edit-email', async (req, res) => {
  try {
    const { token } = req.query;
    if (!token) {
      return res.status(400).send('<h1>Error</h1><p>Missing verification token.</p>');
    }

    // Verify JWT token
    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET || '');
    } catch (jwtErr) {
      return res.status(401).send('<h1>Invalid or Expired Link</h1><p>The approval link is invalid or has expired.</p>');
    }

    if (decoded.renewalId !== parseInt(req.params.id) || decoded.action !== 'approve-edit') {
      return res.status(400).send('<h1>Invalid Request</h1><p>The approval token does not match this renewal request.</p>');
    }

    const { rows } = await db.query('SELECT * FROM renewals WHERE id = $1', [req.params.id]);
    const renewal = rows[0];
    if (!renewal) {
      return res.status(404).send('<h1>Not Found</h1><p>Renewal not found.</p>');
    }

    if (renewal.edit_status === 'approved') {
      return res.send(`
        <!DOCTYPE html>
        <html>
        <head><meta charset="utf-8"><title>Already Approved</title></head>
        <body style="font-family:'Segoe UI',Arial,sans-serif;text-align:center;padding:50px;background-color:#f0f4f8;">
          <div style="background:white;padding:40px;border-radius:12px;max-width:500px;margin:0 auto;box-shadow:0 4px 12px rgba(0,0,0,0.05);">
            <h1 style="color:#10b981;margin-top:0;">✅ Already Approved</h1>
            <p style="color:#475569;font-size:16px;">This edit request has already been approved.</p>
            <p style="color:#94a3b8;font-size:14px;margin-top:20px;">You can close this tab now.</p>
          </div>
        </body>
        </html>
      `);
    }

    await db.query("UPDATE renewals SET edit_status = 'approved' WHERE id = $1", [req.params.id]);
    broadcastEvent('renewals_updated', null);

    await db.query(`
      INSERT INTO notifications (role, title, message, type)
      VALUES ('sales', 'Edit Access Approved', $1, 'success')
    `, [`Admin approved edit access for ${renewal.client_name}`]);

    // Send email notification to sales team
    const { sendEmail } = await import('../services/emailService.js');
    const { rows: salesUsers } = await db.query("SELECT email FROM users WHERE role = 'user' AND is_active = true");
    
    const salesEmails = new Set();
    for (const u of salesUsers) {
      if (u.email) salesEmails.add(u.email);
    }

    const emailHtml = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
    <body style="margin:0;padding:0;background-color:#f0f4f8;font-family:'Segoe UI',Arial,sans-serif;">
      <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f0f4f8;padding:40px 20px;">
        <tr><td align="center">
          <table width="600" cellpadding="0" cellspacing="0" style="background-color:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08);">
            <tr>
              <td style="background:linear-gradient(135deg,#10b981,#059669);padding:36px 40px;text-align:center;">
                <h1 style="color:#ffffff;margin:0;font-size:24px;font-weight:700;">🔓 Edit Access Approved</h1>
                <p style="color:#ffffffcc;margin:8px 0 0;font-size:14px;">Renewal System Update</p>
              </td>
            </tr>
            <tr>
              <td style="padding:40px;">
                <p style="color:#1e293b;font-size:16px;line-height:1.6;margin:0 0 20px;">Dear <strong>CST/Sales Team</strong>,</p>
                <p style="color:#475569;font-size:15px;line-height:1.7;margin:0 0 24px;">
                  The admin has approved your edit request for the following client. You now have access to edit the details of this renewal:
                </p>
                <div style="background:#f8fafc;border-left:4px solid #10b981;border-radius:8px;padding:20px;margin:0 0 24px;">
                  <table width="100%" cellpadding="0" cellspacing="0">
                    <tr><td style="padding:6px 0;color:#64748b;font-size:13px;">Client ID</td><td style="padding:6px 0;color:#1e293b;font-size:14px;font-weight:600;text-align:right;">${escapeHtml(renewal.unique_id)}</td></tr>
                    <tr><td style="padding:6px 0;color:#64748b;font-size:13px;">Client</td><td style="padding:6px 0;color:#1e293b;font-size:14px;font-weight:600;text-align:right;">${escapeHtml(renewal.client_name)}</td></tr>
                    <tr><td style="padding:6px 0;color:#64748b;font-size:13px;">Service</td><td style="padding:6px 0;color:#1e293b;font-size:14px;font-weight:600;text-align:right;">${escapeHtml(renewal.service)}</td></tr>
                    <tr><td style="padding:6px 0;color:#64748b;font-size:13px;">Status</td><td style="padding:6px 0;color:#1e293b;font-size:14px;font-weight:600;text-align:right;">Approved for Edit</td></tr>
                  </table>
                </div>
                <div style="text-align:center;margin:30px 0 10px;">
                  <a href="${process.env.FRONTEND_URL || 'http://localhost:3001'}/renewals?status=all" style="background-color:#10b981;color:#ffffff;padding:12px 28px;text-decoration:none;font-weight:700;border-radius:8px;display:inline-block;box-shadow:0 4px 12px rgba(16,185,129,0.2);">Go to Renewals List</a>
                </div>
                <p style="color:#94a3b8;font-size:13px;margin:32px 0 0;padding-top:20px;border-top:1px solid #e2e8f0;">
                  Regards,<br><strong style="color:#1e293b;">MarsLab Renewals</strong>
                </p>
              </td>
            </tr>
            <tr><td style="background:#f8fafc;padding:20px 40px;text-align:center;"><p style="color:#94a3b8;font-size:12px;margin:0;">Powered by MarsLab Renewal Management System</p></td></tr>
          </table>
        </td></tr>
      </table>
    </body>
    </html>`;

    for (const email of salesEmails) {
      const emailResult = await sendEmail({
        to: email,
        subject: `🔓 Edit Access Approved: ${renewal.client_name} — ${renewal.service}`,
        html: emailHtml,
      });
      await db.query(`
        INSERT INTO email_logs (renewal_id, client_name, service, recipient_email, recipient_type, email_type, subject, status, error_message)
        VALUES ($1, $2, $3, $4, 'sales', 'edit_access_approved', $5, $6, $7)
      `, [renewal.id, renewal.client_name, renewal.service, email, `🔓 Edit Access Approved: ${renewal.client_name} — ${renewal.service}`, emailResult.success ? 'sent' : 'failed', emailResult.error || null]);
    }

    return res.send(`
      <!DOCTYPE html>
      <html>
      <head><meta charset="utf-8"><title>Approved Successfully</title></head>
      <body style="font-family:'Segoe UI',Arial,sans-serif;text-align:center;padding:50px;background-color:#f0f4f8;">
        <div style="background:white;padding:40px;border-radius:12px;max-width:500px;margin:0 auto;box-shadow:0 4px 12px rgba(0,0,0,0.05);">
          <h1 style="color:#10b981;margin-top:0;">✅ Approved Successfully</h1>
          <p style="color:#475569;font-size:16px;">The edit request for <strong>${renewal.client_name}</strong> has been successfully approved.</p>
          <p style="color:#64748b;font-size:14px;margin-top:10px;">The CST team has been notified via email.</p>
          <p style="color:#94a3b8;font-size:14px;margin-top:30px;">You can safely close this tab now.</p>
        </div>
      </body>
      </html>
    `);
  } catch (err) {
    console.error('Email approval error:', err);
    return res.status(500).send('<h1>Error</h1><p>Internal server error occurred.</p>');
  }
});

// Approve Edit
router.put('/:id/approve-edit', authenticateToken, requireRole('super_admin', 'dept_admin'), async (req, res) => {
  try {
    const { rows } = await db.query('SELECT * FROM renewals WHERE id = $1', [req.params.id]);
    const renewal = rows[0];
    if (!renewal) return res.status(404).json({ error: 'Renewal not found.' });
    if (!assertRenewalOwnership(renewal, req, res)) return;

    await db.query('UPDATE renewals SET edit_status = $1 WHERE id = $2', ['approved', req.params.id]);

    await db.query(`
      INSERT INTO notifications (role, title, message, type)
      VALUES ('user', 'Edit Access Approved', $1, 'success')
    `, [`Admin approved edit access for ${renewal.client_name}`]);

    // Send email notification to sales team
    const { sendEmail } = await import('../services/emailService.js');
    const { rows: salesUsers } = await db.query("SELECT email FROM users WHERE role = 'user' AND is_active = true");
    
    const salesEmails = new Set();
    for (const u of salesUsers) {
      if (u.email) salesEmails.add(u.email);
    }

    const emailHtml = `
    <!DOCTYPE html>
    <html>
    <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
    <body style="margin:0;padding:0;background-color:#f0f4f8;font-family:'Segoe UI',Arial,sans-serif;">
      <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f0f4f8;padding:40px 20px;">
        <tr><td align="center">
          <table width="600" cellpadding="0" cellspacing="0" style="background-color:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08);">
            <tr>
              <td style="background:linear-gradient(135deg,#10b981,#059669);padding:36px 40px;text-align:center;">
                <h1 style="color:#ffffff;margin:0;font-size:24px;font-weight:700;">🔓 Edit Access Approved</h1>
                <p style="color:#ffffffcc;margin:8px 0 0;font-size:14px;">Renewal System Update</p>
              </td>
            </tr>
            <tr>
              <td style="padding:40px;">
                <p style="color:#1e293b;font-size:16px;line-height:1.6;margin:0 0 20px;">Dear <strong>CST/Sales Team</strong>,</p>
                <p style="color:#475569;font-size:15px;line-height:1.7;margin:0 0 24px;">
                  The admin has approved your edit request for the following client. You now have access to edit the details of this renewal:
                </p>
                <div style="background:#f8fafc;border-left:4px solid #10b981;border-radius:8px;padding:20px;margin:0 0 24px;">
                  <table width="100%" cellpadding="0" cellspacing="0">
                    <tr><td style="padding:6px 0;color:#64748b;font-size:13px;">Client ID</td><td style="padding:6px 0;color:#1e293b;font-size:14px;font-weight:600;text-align:right;">${escapeHtml(renewal.unique_id)}</td></tr>
                    <tr><td style="padding:6px 0;color:#64748b;font-size:13px;">Client</td><td style="padding:6px 0;color:#1e293b;font-size:14px;font-weight:600;text-align:right;">${escapeHtml(renewal.client_name)}</td></tr>
                    <tr><td style="padding:6px 0;color:#64748b;font-size:13px;">Service</td><td style="padding:6px 0;color:#1e293b;font-size:14px;font-weight:600;text-align:right;">${escapeHtml(renewal.service)}</td></tr>
                    <tr><td style="padding:6px 0;color:#64748b;font-size:13px;">Status</td><td style="padding:6px 0;color:#1e293b;font-size:14px;font-weight:600;text-align:right;">Approved for Edit</td></tr>
                  </table>
                </div>
                <div style="text-align:center;margin:30px 0 10px;">
                  <a href="${process.env.FRONTEND_URL || 'http://localhost:3001'}/renewals?status=all" style="background-color:#10b981;color:#ffffff;padding:12px 28px;text-decoration:none;font-weight:700;border-radius:8px;display:inline-block;box-shadow:0 4px 12px rgba(16,185,129,0.2);">Go to Renewals List</a>
                </div>
                <p style="color:#94a3b8;font-size:13px;margin:32px 0 0;padding-top:20px;border-top:1px solid #e2e8f0;">
                  Regards,<br><strong style="color:#1e293b;">MarsLab Renewals</strong>
                </p>
              </td>
            </tr>
            <tr><td style="background:#f8fafc;padding:20px 40px;text-align:center;"><p style="color:#94a3b8;font-size:12px;margin:0;">Powered by MarsLab Renewal Management System</p></td></tr>
          </table>
        </td></tr>
      </table>
    </body>
    </html>`;

    for (const email of salesEmails) {
      const emailResult = await sendEmail({
        to: email,
        subject: `🔓 Edit Access Approved: ${renewal.client_name} — ${renewal.service}`,
        html: emailHtml,
      });
      await db.query(`
        INSERT INTO email_logs (renewal_id, client_name, service, recipient_email, recipient_type, email_type, subject, status, error_message)
        VALUES ($1, $2, $3, $4, 'sales', 'edit_access_approved', $5, $6, $7)
      `, [renewal.id, renewal.client_name, renewal.service, email, `🔓 Edit Access Approved: ${renewal.client_name} — ${renewal.service}`, emailResult.success ? 'sent' : 'failed', emailResult.error || null]);
    }

    broadcastEvent('renewals_updated', null);
    res.json({ message: 'Edit request approved.' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to approve edit.' });
  }
});

function computeNextRenewalDateByPlan(currentDate, planPeriod, planDuration) {
  const duration = Math.max(1, parseInt(planDuration, 10) || 1);
  const plan = normalizePlanPeriod(planPeriod);
  let monthsToAdd = 12 * duration;
  if (plan === 'monthly_plan') monthsToAdd = 1 * duration;
  else if (plan === 'quarterly_plan') monthsToAdd = 3 * duration;
  else if (plan === 'halfly_plan') monthsToAdd = 6 * duration;

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const base = currentDate ? new Date(currentDate) : new Date(today);
  if (isNaN(base.getTime())) base.setTime(today.getTime());
  base.setHours(0, 0, 0, 0);

  const next = new Date(base);
  next.setMonth(next.getMonth() + monthsToAdd);
  let guard = 0;
  while (next <= today && guard < 120) {
    next.setMonth(next.getMonth() + monthsToAdd);
    guard += 1;
  }

  const year = next.getFullYear();
  const month = String(next.getMonth() + 1).padStart(2, '0');
  const day = String(next.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Renewal Confirmation — Sales team updates renewal status
router.put('/:id/confirm-renewal', authenticateToken, requireRole('super_admin', 'dept_admin', 'user'), async (req, res) => {
  try {
    const renewalId = parseInt(req.params.id, 10);
    if (isNaN(renewalId)) {
      return res.status(400).json({ error: 'Invalid renewal ID.' });
    }

    const { renewal_confirmation, remarks } = req.body;
    const validOptions = [
      'pending',
      'reminder_sent',
      'quote_sent',
      'awaiting_client_approval',
      'payment_pending',
      'renewed',
      'lost',
      'cancelled',
      'quotation_confirmation',
      'awaiting_with_vendor',
      'service_discontinued'
    ];
    
    if (!validOptions.includes(renewal_confirmation)) {
      return res.status(400).json({ error: 'Invalid renewal confirmation option.' });
    }

    const { rows } = await db.query('SELECT * FROM renewals WHERE id = $1', [renewalId]);
    const renewal = rows[0];
    if (!renewal) return res.status(404).json({ error: 'Renewal not found.' });
    if (!assertRenewalOwnership(renewal, req, res)) return;

    if (renewal_confirmation === 'pending') {
      await db.query(`
        UPDATE renewals SET renewal_confirmation = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2
      `, [renewal_confirmation, renewalId]);
      broadcastEvent('renewals_updated', null);
      return res.json({ message: 'Renewal confirmation reset to pending.' });
    }

    // Update renewal confirmation (and renewal_date if 'renewed')
    const { new_renewal_date } = req.body;
    if (renewal_confirmation === 'renewed') {
      if (!new_renewal_date) {
        return res.status(400).json({ error: 'New renewal date is required when status is Renewed.' });
      }

      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const rDate = new Date(new_renewal_date);
      rDate.setHours(0, 0, 0, 0);
      const computedStatus = 'Active';

      const flags = getEmailFlags(new_renewal_date);
      await db.query(`
        UPDATE renewals SET 
          renewal_confirmation = $1, 
          renewal_date = $2,
          status = $3,
          follow_up_status = 'Completed',
          day_30_sent = $4,
          day_20_sent = $5,
          day_15_sent = $6,
          day_10_sent = $7,
          day_5_sent = $8,
          day_3_sent = $9,
          day_0_sent = $10,
          sales_15_sent = $11,
          sales_5_sent = $12,
          sales_3_sent = $13,
          updated_at = CURRENT_TIMESTAMP 
        WHERE id = $14
      `, [
        renewal_confirmation, new_renewal_date, computedStatus,
        flags.day_30_sent, flags.day_20_sent, flags.day_15_sent, flags.day_10_sent, flags.day_5_sent, flags.day_3_sent, flags.day_0_sent, flags.sales_15_sent, flags.sales_5_sent, flags.sales_3_sent,
        renewalId
      ]);

      const previousData = JSON.stringify({
        renewal_date: renewal.renewal_date,
        service: renewal.service,
        value: renewal.value,
        status: renewal.status,
      });

      await db.query(`
        INSERT INTO renewal_history (renewal_id, action, previous_data, new_data, performed_by)
        VALUES ($1, 'renewed', $2, $3, $4)
      `, [
        renewalId,
        previousData,
        JSON.stringify({ renewal_date: new_renewal_date, service: renewal.service, value: renewal.value, status: computedStatus }),
        req.user.id
      ]);
    } else if (['cancelled', 'lost', 'service_discontinued'].includes(renewal_confirmation)) {
      await db.query(`
        UPDATE renewals SET 
          renewal_confirmation = $1, 
          renewal_date = NULL,
          status = '-',
          value = 0,
          follow_up_status = 'Completed',
          day_30_sent = 'No',
          day_20_sent = 'No',
          day_15_sent = 'No',
          day_10_sent = 'No',
          day_5_sent = 'No',
          day_3_sent = 'No',
          day_0_sent = 'No',
          sales_15_sent = 'No',
          sales_5_sent = 'No',
          payment_status = 'No',
          payment_amount = NULL,
          payment_received_date = NULL,
          invoice_status = 'Not',
          invoice_value = NULL,
          invoice_number = NULL,
          invoice_sent_date = NULL,
          updated_at = CURRENT_TIMESTAMP 
        WHERE id = $2
      `, [renewal_confirmation, renewalId]);

      const previousData = JSON.stringify({
        renewal_date: renewal.renewal_date,
        service: renewal.service,
        value: renewal.value,
        status: renewal.status,
      });

      await db.query(`
        INSERT INTO renewal_history (renewal_id, action, previous_data, new_data, performed_by)
        VALUES ($1, 'edited', $2, $3, $4)
      `, [
        renewalId,
        previousData,
        JSON.stringify({ renewal_date: null, service: renewal.service, value: 0, status: '-' }),
        req.user.id
      ]);
    } else if (renewal_confirmation === 'payment_pending') {
      const nextRenewalDate = computeNextRenewalDateByPlan(renewal.renewal_date, renewal.plan_period, renewal.plan_duration);
      const computedStatus = 'Renewed';
      const flags = getEmailFlags(nextRenewalDate);

      await db.query(`
        UPDATE renewals SET 
          renewal_confirmation = $1, 
          renewal_date = $2,
          status = $3,
          day_30_sent = $4,
          day_20_sent = $5,
          day_15_sent = $6,
          day_10_sent = $7,
          day_5_sent = $8,
          day_3_sent = $9,
          day_0_sent = $10,
          sales_15_sent = $11,
          sales_5_sent = $12,
          sales_3_sent = $13,
          updated_at = CURRENT_TIMESTAMP 
        WHERE id = $14
      `, [
        renewal_confirmation, nextRenewalDate, computedStatus,
        flags.day_30_sent, flags.day_20_sent, flags.day_15_sent, flags.day_10_sent, flags.day_5_sent, flags.day_3_sent, flags.day_0_sent, flags.sales_15_sent, flags.sales_5_sent, flags.sales_3_sent,
        renewalId
      ]);

      const previousData = JSON.stringify({
        renewal_date: renewal.renewal_date,
        service: renewal.service,
        value: renewal.value,
        status: renewal.status,
      });

      await db.query(`
        INSERT INTO renewal_history (renewal_id, action, previous_data, new_data, performed_by)
        VALUES ($1, 'renewed', $2, $3, $4)
      `, [
        renewalId,
        previousData,
        JSON.stringify({ renewal_date: nextRenewalDate, service: renewal.service, value: renewal.value, status: computedStatus }),
        req.user.id
      ]);
    } else {
      await db.query(`
        UPDATE renewals SET renewal_confirmation = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2
      `, [renewal_confirmation, renewalId]);
    }

    // Format label for display
    const labelMap = {
      pending: 'Pending',
      reminder_sent: 'Reminder Sent',
      quote_sent: 'Quote Sent',
      awaiting_client_approval: 'Awaiting Client Approval',
      payment_pending: 'Payment Pending',
      renewed: 'Renewed',
      lost: 'Lost',
      cancelled: 'Cancelled',
      quotation_confirmation: 'Quote Sent',
      awaiting_with_vendor: 'Reminder Sent',
      service_discontinued: 'Cancelled'
    };
    const label = labelMap[renewal_confirmation] || renewal_confirmation;

    const roleLabels = {
      super_admin: 'Admin',
      dept_admin: 'Admin',
      user: 'CST team'
    };
    const actorRole = roleLabels[req.user.role] || 'CST team';

    const colorMap = { 
      reminder_sent: '#0284c7', 
      quote_sent: '#6366f1', 
      awaiting_client_approval: '#f59e0b', 
      payment_pending: '#f97316',
      renewed: '#10b981', 
      lost: '#e11d48', 
      cancelled: '#ef4444', 
      quotation_confirmation: '#6366f1', 
      awaiting_with_vendor: '#0284c7', 
      service_discontinued: '#ef4444' 
    };
    const iconMap = { 
      reminder_sent: '🔔', 
      quote_sent: '📄', 
      awaiting_client_approval: '👤', 
      payment_pending: '💳',
      renewed: '✅', 
      lost: '❌', 
      cancelled: '🚫', 
      quotation_confirmation: '📄', 
      awaiting_with_vendor: '🔔', 
      service_discontinued: '🚫' 
    };
    const statusColor = colorMap[renewal_confirmation] || '#6b7280';
    const statusIcon = iconMap[renewal_confirmation] || '📋';

    // Log activity
    await db.query(`
      INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
      VALUES ($1, 'renewal_confirmation', 'renewal', $2, $3)
    `, [req.user.id, renewal.unique_id, `${actorRole} marked ${renewal.client_name} (${renewal.service}) as "${label}". ${remarks ? 'Remarks: ' + remarks : ''}`]);

    // Determine warning/success type
    const notifType = (renewal_confirmation === 'renewed') 
      ? 'success' 
      : (renewal_confirmation === 'service_discontinued') 
        ? 'error' 
        : 'warning';

    // Create notification for sales team and admin team
    await db.query(`
      INSERT INTO notifications (role, title, message, type, link)
      VALUES ('sales', 'Renewal Update', $1, $2, $3)
    `, [
      `${renewal.client_name} (${renewal.service}) has been marked as "${label}" by ${actorRole.toLowerCase()}.${remarks ? ' Remarks: ' + remarks : ''}`,
      notifType,
      `/renewals?search=${renewal.unique_id}`
    ]);

    await db.query(`
      INSERT INTO notifications (role, title, message, type, link)
      VALUES ('admin', 'Renewal Update', $1, $2, $3)
    `, [
      `${renewal.client_name} (${renewal.service}) has been marked as "${label}" by ${actorRole.toLowerCase()}.${remarks ? ' Remarks: ' + remarks : ''}`,
      notifType,
      `/renewals?search=${renewal.unique_id}`
    ]);

    try {
      await sendCliqNotification(`${statusIcon} *Renewal Status Update*\n*Client ID:* ${renewal.unique_id}\n*Client:* ${renewal.client_name}\n*Service:* ${renewal.service}\n*New Status:* ${label}\n*Updated By:* ${actorRole}\n${remarks ? `*Remarks:* ${remarks}` : ''}`);
    } catch (cliqErr) {
      console.warn('Cliq notification non-blocking error:', cliqErr.message);
    }

    // Send email notification to sales team
    try {
      const { sendEmail } = await import('../services/emailService.js');
      
      // Get sales team email(s)
      const { rows: salesUsers } = await db.query("SELECT email FROM users WHERE role = 'user' AND is_active = true");

      const emailHtml = `
      <!DOCTYPE html>
      <html>
      <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
      <body style="margin:0;padding:0;background-color:#f0f4f8;font-family:'Segoe UI',Arial,sans-serif;">
        <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f0f4f8;padding:40px 20px;">
          <tr><td align="center">
            <table width="600" cellpadding="0" cellspacing="0" style="background-color:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08);">
              <tr>
                <td style="background:linear-gradient(135deg,${statusColor},${statusColor}dd);padding:36px 40px;text-align:center;">
                  <h1 style="color:#ffffff;margin:0;font-size:24px;font-weight:700;">${statusIcon} Renewal Status Update</h1>
                  <p style="color:#ffffffcc;margin:8px 0 0;font-size:14px;">CST Team Confirmation</p>
                </td>
              </tr>
              <tr>
                <td style="padding:40px;">
                  <p style="color:#1e293b;font-size:16px;line-height:1.6;margin:0 0 20px;">Dear <strong>CST Team</strong>,</p>
                  <p style="color:#475569;font-size:15px;line-height:1.7;margin:0 0 24px;">
                    The renewal status has been updated for the following client:
                  </p>
                  <div style="background:#f8fafc;border-left:4px solid ${statusColor};border-radius:8px;padding:20px;margin:0 0 24px;">
                    <table width="100%" cellpadding="0" cellspacing="0">
                      <tr><td style="padding:6px 0;color:#64748b;font-size:13px;">Client</td><td style="padding:6px 0;color:#1e293b;font-size:14px;font-weight:600;text-align:right;">${escapeHtml(renewal.client_name)}</td></tr>
                      <tr><td style="padding:6px 0;color:#64748b;font-size:13px;">Service</td><td style="padding:6px 0;color:#1e293b;font-size:14px;font-weight:600;text-align:right;">${escapeHtml(renewal.service)}</td></tr>
                      <tr><td style="padding:6px 0;color:#64748b;font-size:13px;">Renewal Date</td><td style="padding:6px 0;color:#1e293b;font-size:14px;font-weight:600;text-align:right;">${new Date(renewal.renewal_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</td></tr>
                      <tr><td style="padding:6px 0;color:#64748b;font-size:13px;">Status</td><td style="padding:6px 0;color:${statusColor};font-size:14px;font-weight:700;text-align:right;">${escapeHtml(label)}</td></tr>
                      ${remarks ? `<tr><td style="padding:6px 0;color:#64748b;font-size:13px;">Remarks</td><td style="padding:6px 0;color:#1e293b;font-size:14px;text-align:right;">${escapeHtml(remarks)}</td></tr>` : ''}
                    </table>
                  </div>
                  <p style="color:#94a3b8;font-size:13px;margin:32px 0 0;padding-top:20px;border-top:1px solid #e2e8f0;">
                    Regards,<br><strong style="color:#1e293b;">MarsLab Renewals</strong>
                  </p>
                </td>
              </tr>
              <tr><td style="background:#f8fafc;padding:20px 40px;text-align:center;"><p style="color:#94a3b8;font-size:12px;margin:0;">Powered by MarsLab Renewal Management System</p></td></tr>
            </table>
          </td></tr>
        </table>
      </body>
      </html>`;

      for (const salesUser of salesUsers) {
        try {
          const emailResult = await sendEmail({
            to: salesUser.email,
            subject: `${statusIcon} Renewal Update: ${renewal.client_name} — ${label}`,
            html: emailHtml,
          });
          await db.query(`
            INSERT INTO email_logs (renewal_id, client_name, service, recipient_email, recipient_type, email_type, subject, status, error_message)
            VALUES ($1, $2, $3, $4, 'sales', 'renewal_status_update', $5, $6, $7)
          `, [renewal.id, renewal.client_name, renewal.service, salesUser.email, `${statusIcon} Renewal Update: ${renewal.client_name} — ${label}`, emailResult?.success ? 'sent' : 'failed', emailResult?.error || null]);
        } catch (mailUserErr) {
          console.warn('Failed to send renewal update email to:', salesUser.email, mailUserErr.message);
        }
      }
    } catch (emailErr) {
      console.warn('Email notification non-blocking error:', emailErr.message);
    }

    console.log(`🔔 Renewal confirmation: ${renewal.client_name} → "${label}" | Notified sales team.`);

    const { rows: updatedRows } = await db.query('SELECT * FROM renewals WHERE id = $1', [renewalId]);
    broadcastEvent('renewals_updated', updatedRows[0]);

    // Trigger scheduler to send emails/notifications immediately if it was renewed with a new date
    if (renewal_confirmation === 'renewed') {
      try {
        const { processRenewals } = await import('../services/scheduler.js');
        setTimeout(() => processRenewals().catch(err => console.error('Scheduler auto-run error (non-blocking):', err)), 1000);
      } catch (schedErr) {
        console.warn('Scheduler auto-run import error:', schedErr.message);
      }
    }

    res.json(updatedRows[0]);
  } catch (err) {
    console.error('Renewal confirmation error:', err);
    res.status(500).json({ error: 'Failed to update renewal confirmation.' });
  }
});

// Update expiry reason
router.put('/:id/expiry-reason', authenticateToken, requireRole('super_admin', 'dept_admin', 'user'), async (req, res) => {
  try {
    const { expiry_reason } = req.body;
    if (!expiry_reason || !expiry_reason.trim()) {
      return res.status(400).json({ error: 'Expiry reason is required.' });
    }

    const { rows } = await db.query('SELECT * FROM renewals WHERE id = $1', [req.params.id]);
    const renewal = rows[0];
    if (!renewal) return res.status(404).json({ error: 'Renewal not found.' });
    if (!assertRenewalOwnership(renewal, req, res)) return;

    await db.query(`
      UPDATE renewals
      SET expiry_reason = $1, updated_at = CURRENT_TIMESTAMP
      WHERE id = $2
    `, [expiry_reason, req.params.id]);

    await db.query(`
      INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
      VALUES ($1, 'update_expiry_reason', 'renewal', $2, $3)
    `, [req.user.id, renewal.unique_id, `Provided reason for expired renewal of ${renewal.client_name}: ${expiry_reason}`]);

    await notifyAdminAndSales(
      'Renewal Expiry Reason Provided',
      `CST team has provided the reason for expired renewal of client "${renewal.client_name}" (${renewal.service}). Reason: ${expiry_reason}`,
      'info',
      `/renewals?search=${renewal.unique_id}`
    );

    broadcastEvent('renewals_updated', null);
    res.json({ message: 'Expiry reason updated successfully.' });
  } catch (err) {
    console.error('Update expiry reason error:', err);
    res.status(500).json({ error: 'Failed to update expiry reason.' });
  }
});

export default router;
