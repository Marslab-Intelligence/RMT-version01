import db from '../db.js';
import { verifyPassword } from '../utils/passwordPolicy.js';

export class TenantDeletionService {
  /**
   * Request complete tenant data deletion under DPDP Act / GDPR.
   * Requires step-up authentication (user's password verification).
   * Enforces mandatory 7-day cooling-off period before physical purging.
   */
  static async requestDeletion(tenantId, userId, password, reason = 'Customer request') {
    // 1. Step-up password verification
    const { rows: uRows } = await db.query(
      `SELECT password, role FROM users WHERE id = $1 AND tenant_id = $2`,
      [userId, tenantId]
    );

    if (uRows.length === 0) {
      throw new Error('User not found in tenant');
    }

    if (uRows[0].role !== 'super_admin') {
      throw new Error('Only tenant super_admin can request organization data deletion');
    }

    const check = await verifyPassword(uRows[0].password, password);
    if (!check.valid) {
      const err = new Error('Step-up authentication failed: incorrect password');
      err.code = 'STEP_UP_FAILED';
      throw err;
    }

    // 2. Check for active pending deletion request
    const { rows: existing } = await db.query(
      `SELECT * FROM marslab_schema.tenant_deletion_requests 
       WHERE tenant_id = $1 AND status = 'cooling_off'`,
      [tenantId]
    );
    if (existing.length > 0) {
      return {
        alreadyPending: true,
        request: existing[0]
      };
    }

    // 3. Insert deletion request with 7-day cooling-off window
    const coolingOffUntil = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const { rows: reqRows } = await db.query(
      `INSERT INTO marslab_schema.tenant_deletion_requests (
        tenant_id, requested_by, status, cooling_off_until, audit_reason
      ) VALUES ($1, $2, 'cooling_off', $3, $4)
      RETURNING *`,
      [tenantId, userId, coolingOffUntil, reason]
    );

    // 4. Set tenant status to suspended during cooling-off window
    await db.query(
      `UPDATE marslab_schema.tenants SET status = 'suspended', updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [tenantId]
    );

    // 5. Log audit trail
    await db.query(
      `INSERT INTO activity_logs (tenant_id, user_id, action, entity_type, details)
       VALUES ($1, $2, 'delete_request', 'tenant', $3)`,
      [tenantId, userId, `7-day cooling-off data deletion scheduled until ${coolingOffUntil.toISOString()}`]
    ).catch(() => {});

    return {
      success: true,
      cooling_off_until: coolingOffUntil,
      request: reqRows[0]
    };
  }

  /**
   * Cancel a pending deletion request during the 7-day cooling-off window
   */
  static async cancelDeletion(tenantId, userId) {
    const { rows: pending } = await db.query(
      `SELECT * FROM marslab_schema.tenant_deletion_requests 
       WHERE tenant_id = $1 AND status = 'cooling_off'`,
      [tenantId]
    );

    if (pending.length === 0) {
      throw new Error('No pending deletion request found in cooling-off period');
    }

    const reqId = pending[0].id;

    // Update request to cancelled
    await db.query(
      `UPDATE marslab_schema.tenant_deletion_requests 
       SET status = 'cancelled', cancelled_at = CURRENT_TIMESTAMP 
       WHERE id = $1`,
      [reqId]
    );

    // Restore tenant status to active
    await db.query(
      `UPDATE marslab_schema.tenants SET status = 'active', updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [tenantId]
    );

    // Log audit trail
    await db.query(
      `INSERT INTO activity_logs (tenant_id, user_id, action, entity_type, details)
       VALUES ($1, $2, 'cancel_deletion', 'tenant', 'Data deletion request cancelled by administrator. Tenant restored to active.')`,
      [tenantId, userId]
    ).catch(() => {});

    return {
      success: true,
      message: 'Deletion request cancelled. Organization has been restored to active status.'
    };
  }

  /**
   * Permanent purge: Cascade delete tenant and all related data after cooling-off period
   */
  static async executePurge(requestId) {
    const { rows } = await db.query(
      `SELECT * FROM marslab_schema.tenant_deletion_requests WHERE id = $1 AND status = 'cooling_off'`,
      [requestId]
    );

    if (rows.length === 0) {
      throw new Error('Valid cooling-off deletion request not found');
    }

    const request = rows[0];
    const now = new Date();
    if (now < new Date(request.cooling_off_until)) {
      throw new Error('Cannot purge data: 7-day cooling-off window has not expired');
    }

    const tenantId = request.tenant_id;

    // Cascade delete tenant record (foreign keys with ON DELETE CASCADE handle all related records)
    await db.query(`DELETE FROM marslab_schema.tenants WHERE id = $1`, [tenantId]);

    return {
      purged: true,
      tenantId,
      purgedAt: new Date().toISOString()
    };
  }
}
