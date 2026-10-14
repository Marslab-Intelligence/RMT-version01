import db from '../db.js';

/**
 * Atomically claims a dispatch row before sending to guarantee idempotency (Section 8.1, D-18).
 * Returns { claimed: true, logId } if successfully claimed, or { claimed: false } if already claimed/sent.
 */
export async function claimDispatch({ renewalId, cycleKey, stepId, channel = 'email', recipient = null, tenantId = null }, client = db) {
  const { rows } = await client.query(`
    INSERT INTO reminder_dispatch_log (tenant_id, renewal_id, cycle_key, step_id, channel, recipient, status)
    VALUES (
      COALESCE($1, NULLIF(current_setting('app.tenant_id', true), '')::uuid),
      $2, $3, $4, $5, $6, 'claimed'
    )
    ON CONFLICT (renewal_id, cycle_key, step_id, channel) DO NOTHING
    RETURNING id, status
  `, [tenantId, renewalId, cycleKey, stepId, channel, recipient]);

  if (rows.length === 0) {
    return { claimed: false, logId: null };
  }
  return { claimed: true, logId: rows[0].id };
}

/**
 * Update the status of a claimed dispatch row after sending completes or fails.
 */
export async function markDispatched(logId, { status = 'sent', errorMessage = null }, client = db) {
  if (!logId) return;
  await client.query(`
    UPDATE reminder_dispatch_log
    SET status = $1::varchar, error_message = $2, sent_at = CASE WHEN $1::text = 'sent' THEN CURRENT_TIMESTAMP ELSE sent_at END
    WHERE id = $3
  `, [status, errorMessage, logId]);
}

/**
 * Check if a reminder step has already been dispatched/claimed for this cycle.
 */
export async function isStepDispatched({ renewalId, cycleKey, stepId, channel = 'email' }, client = db) {
  const { rows } = await client.query(`
    SELECT status FROM reminder_dispatch_log
    WHERE renewal_id = $1 AND cycle_key = $2 AND step_id = $3 AND channel = $4
    LIMIT 1
  `, [renewalId, cycleKey, stepId, channel]);

  return rows.length > 0 && rows[0].status === 'sent';
}

/**
 * Get dispatch logs for a specific renewal.
 */
export async function getDispatchLogsForRenewal(renewalId, client = db) {
  const { rows } = await client.query(`
    SELECT * FROM reminder_dispatch_log
    WHERE renewal_id = $1
    ORDER BY created_at DESC
  `, [renewalId]);
  return rows;
}
