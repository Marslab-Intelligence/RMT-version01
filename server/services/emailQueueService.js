import db from '../db.js';
import { sendEmailDirect } from './emailService.js';
import { getTenantId } from '../context/tenantContext.js';

/**
 * Enqueue an email into the durable email_queue (Section 8.11).
 * Attempts immediate dispatch if immediate = true (default).
 */
export async function enqueueEmail({
  tenantId = null,
  renewalId = null,
  to,
  subject,
  html,
  from = null,
  replyTo = null,
  cc = null,
  recipientType = 'client',
  clientName = null,
  service = null,
  immediate = true,
}, client = db) {
  const resolvedTenantId = tenantId || getTenantId();

  const { rows } = await client.query(`
    INSERT INTO email_queue (
      tenant_id, renewal_id, recipient_email, recipient_type,
      subject, html_body, from_address, reply_to, cc_address,
      status, next_retry_at
    )
    VALUES (
      COALESCE($1, NULLIF(current_setting('app.tenant_id', true), '')::uuid),
      $2, $3, $4, $5, $6, $7, $8, $9, 'queued', CURRENT_TIMESTAMP
    )
    RETURNING id
  `, [
    resolvedTenantId, renewalId, to, recipientType,
    subject, html, from, replyTo, cc
  ]);

  const queueId = rows[0]?.id;

  if (immediate && queueId) {
    return await dispatchQueueItem(queueId, { clientName, service }, client);
  }

  return { success: true, queued: true, queueId };
}

/**
 * Dispatches a single queued email item and updates queue/log tables.
 */
export async function dispatchQueueItem(queueId, metadata = {}, client = db) {
  const { rows: [item] } = await client.query(
    `SELECT * FROM email_queue WHERE id = $1`,
    [queueId]
  );
  if (!item) return { success: false, error: 'Queue item not found' };

  try {
    const result = await sendEmailDirect({
      to: item.recipient_email,
      cc: item.cc_address,
      from: item.from_address,
      replyTo: item.reply_to,
      subject: item.subject,
      html: item.html_body,
      tenantId: item.tenant_id,
    });

    if (result.success) {
      await client.query(`
        UPDATE email_queue 
        SET status = 'sent', attempts = attempts + 1, updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
      `, [queueId]);

      // Record in email_logs
      await client.query(`
        INSERT INTO email_logs (
          tenant_id, renewal_id, client_name, service, recipient_email,
          recipient_type, email_type, subject, status
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'sent')
      `, [
        item.tenant_id, item.renewal_id, metadata.clientName || 'Client', metadata.service || 'Service',
        item.recipient_email, item.recipient_type, 'reminder', item.subject
      ]);

      return { success: true, simulated: result.simulated };
    } else {
      throw new Error(result.error || 'Failed to dispatch email');
    }
  } catch (err) {
    const attempts = (item.attempts || 0) + 1;
    const isExhausted = attempts >= item.max_attempts;
    const nextRetryMinutes = attempts * 5;

    await client.query(`
      UPDATE email_queue 
      SET status = $1, attempts = $2, last_error = $3,
          next_retry_at = CURRENT_TIMESTAMP + ($4 || ' minutes')::interval,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = $5
    `, [
      isExhausted ? 'failed' : 'queued',
      attempts,
      err.message,
      nextRetryMinutes,
      queueId
    ]);

    await client.query(`
      INSERT INTO email_logs (
        tenant_id, renewal_id, client_name, service, recipient_email,
        recipient_type, email_type, subject, status, error_message
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'failed', $9)
    `, [
      item.tenant_id, item.renewal_id, metadata.clientName || 'Client', metadata.service || 'Service',
      item.recipient_email, item.recipient_type, 'reminder', item.subject, err.message
    ]);

    return { success: false, error: err.message, attempts, isExhausted };
  }
}

/**
 * Process pending/retriable email queue items.
 */
export async function processEmailQueue(targetTenantId = null) {
  let query = `
    SELECT id, tenant_id FROM email_queue 
    WHERE status IN ('queued', 'failed') 
      AND attempts < max_attempts 
      AND next_retry_at <= CURRENT_TIMESTAMP
  `;
  const params = [];
  if (targetTenantId) {
    query += ` AND tenant_id = $1`;
    params.push(targetTenantId);
  }
  query += ` ORDER BY created_at ASC LIMIT 50`;

  const { rows } = await db.query(query, params);
  const results = [];
  for (const item of rows) {
    const res = await dispatchQueueItem(item.id);
    results.push({ id: item.id, ...res });
  }
  return results;
}
