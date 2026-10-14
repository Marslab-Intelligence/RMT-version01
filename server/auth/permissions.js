/**
 * Canonical RBAC Permission Matrix & Capability Authorization (Section 4.1, D-16)
 *
 * Supported Roles:
 * - ceo: Read-only executive dashboard and audit logs across all departments. No operational mutations.
 * - super_admin: Full platform control, billing, tenant settings, all departments/services/users.
 * - dept_admin: Department-scoped administrative control. Manage services, users (user role), renewals, reminders.
 * - user: Service/assigned-scoped day-to-day operations. Manage assigned renewals. Cannot see costs by default.
 */

export const ROLES = Object.freeze({
  CEO: 'ceo',
  SUPER_ADMIN: 'super_admin',
  DEPT_ADMIN: 'dept_admin',
  USER: 'user',
});

export const CAPABILITIES = Object.freeze({
  VIEW_RENEWALS_REPORTS: 'view_renewals_reports',
  MANAGE_DEPARTMENTS: 'manage_departments',
  MANAGE_SERVICES: 'manage_services',
  ASSIGN_DEPT_ADMINS: 'assign_dept_admins',
  MANAGE_USERS: 'manage_users',
  MANAGE_RENEWALS: 'manage_renewals',
  MANAGE_REMINDERS: 'manage_reminders',
  VIEW_COSTS_MARGINS: 'view_costs_margins',
  MANAGE_BILLING: 'manage_billing',
  MANAGE_TENANT_SETTINGS: 'manage_tenant_settings',
  EXPORT_DATA: 'export_data',
  VIEW_AUDIT_LOGS: 'view_audit_logs',
});

export const PERMISSION_MATRIX = Object.freeze({
  [CAPABILITIES.VIEW_RENEWALS_REPORTS]: ['ceo', 'super_admin', 'dept_admin', 'user'],
  [CAPABILITIES.MANAGE_DEPARTMENTS]: ['super_admin'],
  [CAPABILITIES.MANAGE_SERVICES]: ['super_admin', 'dept_admin'],
  [CAPABILITIES.ASSIGN_DEPT_ADMINS]: ['super_admin'],
  [CAPABILITIES.MANAGE_USERS]: ['super_admin', 'dept_admin'],
  [CAPABILITIES.MANAGE_RENEWALS]: ['super_admin', 'dept_admin', 'user'],
  [CAPABILITIES.MANAGE_REMINDERS]: ['super_admin', 'dept_admin'],
  [CAPABILITIES.VIEW_COSTS_MARGINS]: ['ceo', 'super_admin', 'dept_admin'], // 'user' allowed conditionally
  [CAPABILITIES.MANAGE_BILLING]: ['super_admin'],
  [CAPABILITIES.MANAGE_TENANT_SETTINGS]: ['super_admin'],
  [CAPABILITIES.EXPORT_DATA]: ['super_admin', 'dept_admin'],
  [CAPABILITIES.VIEW_AUDIT_LOGS]: ['ceo', 'super_admin', 'dept_admin'],
});

/**
 * Checks if a user has a specific capability, factoring in conditional tenant settings and role scoping.
 */
export function hasCapability(user, capability, context = {}) {
  if (!user || !user.role) return false;

  // CEO Security Barrier: strictly read-only for operational mutations
  if (user.role === 'ceo') {
    const mutationCapabilities = [
      CAPABILITIES.MANAGE_DEPARTMENTS,
      CAPABILITIES.MANAGE_SERVICES,
      CAPABILITIES.ASSIGN_DEPT_ADMINS,
      CAPABILITIES.MANAGE_USERS,
      CAPABILITIES.MANAGE_RENEWALS,
      CAPABILITIES.MANAGE_REMINDERS,
      CAPABILITIES.MANAGE_BILLING,
      CAPABILITIES.MANAGE_TENANT_SETTINGS,
    ];
    if (mutationCapabilities.includes(capability)) {
      return false;
    }
  }

  // Cost and margin capability check (D-16)
  if (capability === CAPABILITIES.VIEW_COSTS_MARGINS) {
    return canViewCostAndMargin(user, context.tenant || context.req?.tenant);
  }

  const allowedRoles = PERMISSION_MATRIX[capability];
  if (!allowedRoles || !allowedRoles.includes(user.role)) {
    return false;
  }

  // Dept admin scope checks if target department is provided in context
  if (user.role === 'dept_admin' && context.targetDepartmentId != null) {
    const userDept = user.departmentId || user.department_id;
    if (userDept != null && Number(userDept) !== Number(context.targetDepartmentId)) {
      return false;
    }
  }

  return true;
}

/**
 * Determines whether the given user can view purchase costs and margins.
 * CEO, super_admin, and dept_admin can always view.
 * 'user' role is OFF by default, enabled only if tenant setting allow_user_view_cost is true.
 */
export function canViewCostAndMargin(user, tenant = null) {
  if (!user || !user.role) return false;
  if (['ceo', 'super_admin', 'dept_admin'].includes(user.role)) return true;
  if (user.role === 'user') {
    return Boolean(tenant?.allow_user_view_cost);
  }
  return false;
}

/**
 * Express middleware to enforce capability-based authorization.
 * Replaces ad-hoc role 'if's across routes.
 */
export function authorize(capability, getContext = null) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Access denied: Authentication required.' });
    }

    let context = { req, tenant: req.tenant };
    if (typeof getContext === 'function') {
      try {
        const extraContext = getContext(req);
        context = { ...context, ...extraContext };
      } catch (err) {
        return res.status(400).json({ error: 'Failed to evaluate authorization context.' });
      }
    }

    if (!hasCapability(req.user, capability, context)) {
      return res.status(403).json({
        error: `Forbidden: role '${req.user.role}' lacks capability '${capability}'.`
      });
    }

    next();
  };
}

/**
 * Field-level serialization: removes purchase_cost, total_purchase_cost, and profit
 * if the user is not permitted to see costs and margins (Section 4.4 & D-16).
 */
export function sanitizeRenewalForUser(record, user, tenant = null) {
  if (!record || typeof record !== 'object') return record;
  if (canViewCostAndMargin(user, tenant)) return record;

  const sanitized = { ...record };
  delete sanitized.purchase_cost;
  delete sanitized.total_purchase_cost;
  delete sanitized.profit;
  return sanitized;
}

/**
 * Sanitizes an array of renewal records for cost/margin visibility.
 */
export function sanitizeRenewalsList(records, user, tenant = null) {
  if (!Array.isArray(records)) return records;
  if (canViewCostAndMargin(user, tenant)) return records;
  return records.map(r => sanitizeRenewalForUser(r, user, tenant));
}
