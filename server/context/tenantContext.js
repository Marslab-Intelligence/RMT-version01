import { AsyncLocalStorage } from 'node:async_hooks';

const tenantStorage = new AsyncLocalStorage();

/**
 * Runs a function within an isolated tenant context.
 * @param {Object} context - { tenantId, tenantSlug, tenant, userId, userRole, userEmail, bypassRls }
 * @param {Function} fn - Function to execute within this context
 */
export function runWithTenantContext(context, fn) {
  return tenantStorage.run(context, fn);
}

/**
 * Retrieves the active tenant context for the current async execution branch.
 * @returns {Object|null}
 */
export function getTenantContext() {
  return tenantStorage.getStore() || null;
}

/**
 * Retrieves the active tenantId (UUID string) or null.
 * @returns {string|null}
 */
export function getTenantId() {
  const store = tenantStorage.getStore();
  return store?.tenantId || null;
}

/**
 * Checks whether RLS bypass is explicitly active for the current context.
 * @returns {boolean}
 */
export function isBypassRls() {
  const store = tenantStorage.getStore();
  return Boolean(store?.bypassRls);
}

/**
 * Safely updates a property on the active context (e.g. attaching user after auth).
 */
export function updateTenantContext(updates) {
  const store = tenantStorage.getStore();
  if (store && updates && typeof updates === 'object') {
    Object.assign(store, updates);
  }
}
