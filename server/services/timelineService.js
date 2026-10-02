import db from '../db.js';
import { getTenantId } from '../context/tenantContext.js';

export const DEFAULT_TIMELINE_STEPS = [
  { id: 'client_30', days_before: 30, channels: ['email'], recipients: ['client'], template: 'standard_30' },
  { id: 'client_20', days_before: 20, channels: ['email'], recipients: ['client'], template: 'standard_20' },
  { id: 'sales_15', days_before: 15, channels: ['email'], recipients: ['owner', 'dept_admin'], template: 'sales_15' },
  { id: 'client_15', days_before: 15, channels: ['email'], recipients: ['client'], template: 'standard_15' },
  { id: 'client_10', days_before: 10, channels: ['email'], recipients: ['client'], template: 'standard_10' },
  { id: 'sales_5',  days_before: 5,  channels: ['email'], recipients: ['owner', 'dept_admin'], template: 'sales_5' },
  { id: 'client_5',  days_before: 5,  channels: ['email'], recipients: ['client'], template: 'standard_5' },
  { id: 'client_3',  days_before: 3,  channels: ['email'], recipients: ['client'], template: 'standard_3' },
  { id: 'client_0',  days_before: 0,  channels: ['email'], recipients: ['client'], template: 'standard_0' },
];

/**
 * Resolve timeline steps for a specific renewal according to resolution order:
 * Category -> Department -> Tenant Default -> Built-in Default (Section 8.1).
 */
export async function resolveTimelineForRenewal(renewal, client = db) {
  // 1. Try Category-scoped timeline
  if (renewal.category_id) {
    const { rows: catRows } = await client.query(
      `SELECT steps FROM reminder_timelines 
       WHERE scope_type = 'category' AND scope_id = $1 AND is_active = TRUE 
       ORDER BY updated_at DESC LIMIT 1`,
      [String(renewal.category_id)]
    );
    if (catRows.length > 0 && Array.isArray(catRows[0].steps) && catRows[0].steps.length > 0) {
      return { source: 'category', steps: catRows[0].steps };
    }
  }

  // 2. Try Department-scoped timeline
  if (renewal.department_id) {
    const { rows: deptRows } = await client.query(
      `SELECT steps FROM reminder_timelines 
       WHERE scope_type = 'department' AND scope_id = $1 AND is_active = TRUE 
       ORDER BY updated_at DESC LIMIT 1`,
      [String(renewal.department_id)]
    );
    if (deptRows.length > 0 && Array.isArray(deptRows[0].steps) && deptRows[0].steps.length > 0) {
      return { source: 'department', steps: deptRows[0].steps };
    }
  }

  // 3. Try Tenant-scoped timeline
  const { rows: tenantRows } = await client.query(
    `SELECT steps FROM reminder_timelines 
     WHERE scope_type = 'tenant' AND is_active = TRUE 
     ORDER BY updated_at DESC LIMIT 1`
  );
  if (tenantRows.length > 0 && Array.isArray(tenantRows[0].steps) && tenantRows[0].steps.length > 0) {
    return { source: 'tenant', steps: tenantRows[0].steps };
  }

  // 4. Fallback to default ladder
  return { source: 'default', steps: DEFAULT_TIMELINE_STEPS };
}

/**
 * Get all configured timelines for the tenant.
 */
export async function getTimelines(client = db) {
  const { rows } = await client.query(`
    SELECT * FROM reminder_timelines 
    ORDER BY 
      CASE scope_type 
        WHEN 'category' THEN 1 
        WHEN 'department' THEN 2 
        ELSE 3 
      END,
      updated_at DESC
  `);
  return rows;
}

/**
 * Save or update a reminder timeline.
 */
export async function saveTimeline({ id, scope_type, scope_id, steps, is_active = true, tenant_id = null }, client = db) {
  const resolvedTenantId = tenant_id || getTenantId();
  if (id) {
    const { rows } = await client.query(`
      UPDATE reminder_timelines 
      SET scope_type = $1, scope_id = $2, steps = $3, is_active = $4, updated_at = CURRENT_TIMESTAMP
      WHERE id = $5
      RETURNING *
    `, [scope_type, scope_id || null, JSON.stringify(steps), is_active, id]);
    return rows[0];
  } else {
    const { rows } = await client.query(`
      INSERT INTO reminder_timelines (tenant_id, scope_type, scope_id, steps, is_active)
      VALUES (COALESCE($1, NULLIF(current_setting('app.tenant_id', true), '')::uuid), $2, $3, $4, $5)
      RETURNING *
    `, [resolvedTenantId, scope_type, scope_id || null, JSON.stringify(steps), is_active]);
    return rows[0];
  }
}

/**
 * Delete a reminder timeline.
 */
export async function deleteTimeline(id, client = db) {
  const { rows } = await client.query(
    `DELETE FROM reminder_timelines WHERE id = $1 RETURNING id`,
    [id]
  );
  return rows.length > 0;
}
