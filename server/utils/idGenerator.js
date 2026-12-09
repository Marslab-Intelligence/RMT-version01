import db from '../db.js';

/**
 * Atomically generates the next sequential renewal ID for a given tenant (D-13).
 * Uses PostgreSQL row-level locks on `tenant_counters` to prevent race conditions
 * and eliminates memory-heavy full table scans.
 *
 * @param {string} tenantId - The UUID of the tenant
 * @param {string} [idPrefix='RMT'] - Prefix, e.g. 'RMT' or tenant custom prefix
 * @param {number} [padLength=4] - Minimum digits padding (e.g. 4 -> 0001)
 * @returns {Promise<string>} e.g. "RMT-0042"
 */
export async function getNextRenewalId(tenantId, idPrefix = null, padLength = 4) {
  if (!tenantId) {
    throw new Error('tenantId is required to generate sequential ID');
  }

  let prefix = idPrefix;
  if (!prefix) {
    const { rows: tRows } = await db.query('SELECT id_prefix FROM tenants WHERE id = $1', [tenantId]);
    prefix = tRows[0]?.id_prefix || 'RMT';
  }

  const { rows } = await db.query(`
    INSERT INTO tenant_counters (tenant_id, counter_type, last_val, updated_at)
    VALUES ($1, 'renewal', 1, CURRENT_TIMESTAMP)
    ON CONFLICT (tenant_id, counter_type)
    DO UPDATE SET last_val = tenant_counters.last_val + 1, updated_at = CURRENT_TIMESTAMP
    RETURNING last_val;
  `, [tenantId]);

  const nextVal = rows[0].last_val;
  const padded = String(nextVal).padStart(padLength, '0');
  return `${prefix}-${padded}`;
}

/**
 * Atomically allocates N consecutive sequential renewal IDs for batch/CSV import.
 *
 * @param {string} tenantId - The UUID of the tenant
 * @param {number} count - Number of IDs to reserve
 * @param {string} [idPrefix=null] - Prefix
 * @param {number} [padLength=4] - Minimum digits padding
 * @param {object} [connection=db] - Active database transaction when called from an import
 * @returns {Promise<string[]>} List of allocated IDs
 */
export async function getNextRenewalIdsBatch(tenantId, count, idPrefix = null, padLength = 4, connection = db) {
  if (!tenantId) throw new Error('tenantId is required');
  if (count <= 0) return [];

  let prefix = idPrefix;
  if (!prefix) {
    const { rows: tRows } = await connection.query('SELECT id_prefix FROM tenants WHERE id = $1', [tenantId]);
    prefix = tRows[0]?.id_prefix || 'RMT';
  }

  const { rows } = await connection.query(`
    INSERT INTO tenant_counters (tenant_id, counter_type, last_val, updated_at)
    VALUES ($1, 'renewal', $2, CURRENT_TIMESTAMP)
    ON CONFLICT (tenant_id, counter_type)
    DO UPDATE SET last_val = tenant_counters.last_val + $2, updated_at = CURRENT_TIMESTAMP
    RETURNING last_val;
  `, [tenantId, count]);

  const endVal = Number(rows[0].last_val);
  const startVal = endVal - count + 1;

  const ids = [];
  for (let val = startVal; val <= endVal; val++) {
    ids.push(`${prefix}-${String(val).padStart(padLength, '0')}`);
  }
  return ids;
}
