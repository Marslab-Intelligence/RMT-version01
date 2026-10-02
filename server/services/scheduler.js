import db from '../db.js';
import { sendEmail, getTenantSenderConfig } from './emailService.js';
import { sendCliqNotification } from './cliqService.js';
import {
  clientReminderEmail,
  salesReminderEmail,
  renewalExpiredAdminEmail,
  noticeWindowAlertEmail,
  dailyDigestEmail
} from '../templates/emailTemplates.js';
import { formatDate } from '../utils/dateFormat.js';
import { runWithTenantContext, getTenantId } from '../context/tenantContext.js';
import { resolveTimelineForRenewal } from './timelineService.js';
import { claimDispatch, markDispatched } from './dispatchLogService.js';
import { getUnsubscribeUrl } from '../utils/optOutToken.js';
import { transitionSubscription } from '../middleware/subscriptionGate.js';
import { recalculateUsage } from './planService.js';

export function getDaysLeft(renewalDate, timezone = 'Asia/Kolkata') {
  if (!renewalDate) return 9999;
  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date());
  const today = new Date(todayStr + 'T00:00:00Z');
  const renewalStr = String(renewalDate).split('T')[0];
  const renewal = new Date(renewalStr + 'T00:00:00Z');
  const diff = renewal.getTime() - today.getTime();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

export function getDaysUntilNotice(renewalDate, noticeDays = 30, timezone = 'Asia/Kolkata') {
  if (!renewalDate) return { daysUntilNotice: 9999, noticeDeadlineStr: '' };
  const renewalStr = String(renewalDate).split('T')[0];
  const renewal = new Date(renewalStr + 'T00:00:00Z');
  const noticeDeadline = new Date(renewal);
  noticeDeadline.setDate(noticeDeadline.getDate() - (parseInt(noticeDays, 10) || 30));

  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date());
  const today = new Date(todayStr + 'T00:00:00Z');
  const diff = noticeDeadline.getTime() - today.getTime();
  const daysUntilNotice = Math.ceil(diff / (1000 * 60 * 60 * 24));
  const noticeDeadlineStr = noticeDeadline.toISOString().split('T')[0];
  return { daysUntilNotice, noticeDeadlineStr };
}

async function getRenewalRecipients(renewal, client = db) {
  let adminEmails = '';
  if (renewal.department_id) {
    const { rows: admins } = await client.query(
      `SELECT email FROM users 
       WHERE is_active = true 
         AND (role = 'super_admin' OR (role = 'dept_admin' AND department_id = $1))`,
      [renewal.department_id]
    );
    adminEmails = admins.map(a => a.email).filter(Boolean).join(',');
  }
  if (!adminEmails) {
    const { rows: superAdmins } = await client.query(
      `SELECT email FROM users WHERE is_active = true AND role = 'super_admin'`
    );
    adminEmails = superAdmins.map(a => a.email).filter(Boolean).join(',');
  }

  let ownerEmail = renewal.sales_email;
  if (!ownerEmail && renewal.owner) {
    const { rows: ownerUser } = await client.query(
      `SELECT email FROM users WHERE is_active = true AND (full_name ILIKE $1 OR username ILIKE $1) LIMIT 1`,
      [renewal.owner]
    );
    if (ownerUser.length > 0) ownerEmail = ownerUser[0].email;
  }
  if (!ownerEmail && renewal.category_id) {
    const { rows: catUsers } = await client.query(
      `SELECT email FROM users WHERE is_active = true AND category_id = $1 LIMIT 1`,
      [renewal.category_id]
    );
    if (catUsers.length > 0) ownerEmail = catUsers[0].email;
  }

  return {
    adminEmails: adminEmails || '',
    ownerEmail: ownerEmail || adminEmails || '',
  };
}

async function processRenewalsForTenant(tenant) {
  console.log(`\n⏰ [${new Date().toISOString()}] Running renewal scheduler for tenant: ${tenant.company_name || tenant.slug} (${tenant.id})...`);

  // Section 8.1: Check if tenant is past_due or suspended
  if (['past_due', 'suspended', 'cancelled'].includes(tenant.status)) {
    console.log(`   ⏸️ Reminders paused because tenant subscription status is '${tenant.status}'.`);
    return;
  }

  const client = await db.connect();
  let lockAcquired = false;
  let jobRunId = null;

  try {
    // D-18: Multi-instance concurrency protection via session advisory lock per tenant
    const { rows: [lock] } = await client.query(
      "SELECT pg_try_advisory_lock(hashtext('rmt_renewal_scheduler_' || $1)) AS acquired",
      [tenant.id]
    );
    if (!lock?.acquired) {
      console.log(`🔒 Another worker holds rmt_renewal_scheduler advisory lock for tenant ${tenant.slug}. Skipping run.`);
      return;
    }
    lockAcquired = true;

    // Track job run in job_runs table
    const { rows: [jobRun] } = await client.query(
      "INSERT INTO job_runs (tenant_id, job_name, status) VALUES ($1, 'renewal_scheduler', 'running') RETURNING id",
      [tenant.id]
    );
    jobRunId = jobRun.id;

    // Check if email automation is stopped for this tenant
    const { rows: settings } = await client.query(
      `SELECT value FROM automation_settings WHERE key = 'email_automation'`
    );
    const isRunning = settings.length > 0 ? settings[0].value === 'start' : false;
    if (!isRunning) {
      console.log(`   🚫 Email automation is currently STOPPED for ${tenant.slug}. Skipping scheduled checks.`);
      await client.query(
        "UPDATE job_runs SET status = 'skipped', finished_at = CURRENT_TIMESTAMP WHERE id = $1",
        [jobRunId]
      );
      return;
    }

    const tenantSenderConfig = await getTenantSenderConfig(tenant.id);
    const timezone = tenant.timezone || 'Asia/Kolkata';

    // D-04: The scheduler must NEVER overwrite human-set renewal_confirmation or status to 'Renewed'
    const { rows: renewals } = await client.query(`
      SELECT * FROM renewals 
      WHERE status IN ('Active', 'Pending Renewal')
        AND is_deleted = FALSE
    `);

    console.log(`   Found ${renewals.length} active renewals to check.`);

    for (const renewal of renewals) {
      const recipients = await getRenewalRecipients(renewal, client);
      const daysLeft = getDaysLeft(renewal.renewal_date, timezone);
      const cycleKey = renewal.cycle_key || `cycle_${String(renewal.renewal_date || '').split('T')[0]}`;
      const emailData = {
        clientName: renewal.client_name,
        service: renewal.service,
        renewalDate: formatDate(renewal.renewal_date),
        daysLeft,
        product: renewal.product,
        description: renewal.description,
      };

      // 1. Auto-update status when expired
      if (daysLeft < 0) {
        if (renewal.status !== 'Expired') {
          await client.query(`UPDATE renewals SET status = 'Expired', updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [renewal.id]);

          await client.query(`
            INSERT INTO notifications (role, title, message, type)
            VALUES ('sales', 'Renewal Expired', $1, 'error')
          `, [`${renewal.client_name}'s ${renewal.service} renewal has expired.`]);

          await client.query(`
            INSERT INTO notifications (role, title, message, type)
            VALUES ('sales', 'Renewal Expired - Reason Required', $1, 'error')
          `, [`${renewal.client_name}'s ${renewal.service} renewal has expired. Please provide a reason for the expiry.`]);

          await sendCliqNotification(`❌ *Renewal Expired*\n*Client ID:* ${renewal.unique_id}\n*Client:* ${renewal.client_name}\n*Service:* ${renewal.service}\n*Status:* Has expired.`, false);

          try {
            const expiredTemplate = renewalExpiredAdminEmail({
              clientName: renewal.client_name,
              service: renewal.service,
              renewalDate: formatDate(renewal.renewal_date),
              uniqueId: renewal.unique_id,
              owner: renewal.owner,
              secondaryEmail: renewal.sales_email,
            });
            const emailResult = await sendEmail({
              from: tenantSenderConfig.senderString,
              to: recipients.adminEmails || tenantSenderConfig.senderEmail,
              cc: recipients.ownerEmail,
              subject: expiredTemplate.subject,
              html: expiredTemplate.html,
              tenantId: tenant.id,
            });
            console.log(`   📧 Expiry alert → Admin(s): ${recipients.adminEmails} | Owner: ${recipients.ownerEmail} (${emailResult.success ? '✅' : '❌ ' + emailResult.error})`);

            await client.query(`
              INSERT INTO email_logs (renewal_id, client_name, service, recipient_email, recipient_type, email_type, subject, status, error_message)
              VALUES ($1, $2, $3, $4, 'admin', 'renewal_expired', $5, $6, $7)
            `, [renewal.id, renewal.client_name, renewal.service, recipients.adminEmails, expiredTemplate.subject, emailResult.success ? 'sent' : 'failed', emailResult.error || null]);
          } catch (emailErr) {
            console.error(`   ❌ Failed to send expiry alert email:`, emailErr.message);
          }
        }
        continue;
      } else if (daysLeft <= 30) {
        if (renewal.status !== 'Pending Renewal') {
          await client.query(`UPDATE renewals SET status = 'Pending Renewal', updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [renewal.id]);
        }
      } else {
        if (renewal.status !== 'Active') {
          await client.query(`UPDATE renewals SET status = 'Active', updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [renewal.id]);
        }
      }

      // Check pause conditions for reminders (Section 8.1)
      const confLower = String(renewal.renewal_confirmation || '').toLowerCase();
      const isPaused = ['renewed', 'cancelled', 'lost', 'service_discontinued'].includes(confLower) ||
                       ['Renewed', 'Cancelled', 'Lost', 'Service Discontinued'].includes(renewal.status);
      if (isPaused) {
        continue;
      }

      // 2. Resolve reminder timeline for this renewal (Category -> Dept -> Tenant)
      const { steps: timelineSteps } = await resolveTimelineForRenewal(renewal, client);

      // ==========================================
      // SECTION 3: AUTOMATED CLIENT EMAIL REMINDERS
      // D-05: NO internal staff CC on client reminder emails
      // ==========================================
      const clientStep = timelineSteps.find(s => s.days_before === daysLeft && s.recipients.includes('client'));
      if (clientStep) {
        if (renewal.stop_email) {
          console.log(`   🚫 Email stopped for client: ${renewal.client_name} (${renewal.service}). Skipping client reminder.`);
        } else {
          const stepId = clientStep.id || `client_${clientStep.days_before}`;

          // D-18: Claim-before-send duplicate suppression
          const { claimed, logId } = await claimDispatch({
            renewalId: renewal.id,
            cycleKey,
            stepId,
            channel: 'email',
            recipient: renewal.client_email,
            tenantId: tenant.id,
          }, client);

          if (!claimed) {
            console.log(`   ⏭️ Reminder ${stepId} already claimed/dispatched for renewal ${renewal.id}. Skipping duplicate.`);
          } else {
            const unsubscribeUrl = getUnsubscribeUrl(renewal);
            const template = clientReminderEmail({
              ...emailData,
              companyName: tenant.company_name,
              unsubscribeUrl,
            });

            // D-05: Send to Client Email with NO internal staff CC
            const replyTo = recipients.ownerEmail || tenantSenderConfig.senderEmail;
            const clientResult = await sendEmail({
              from: tenantSenderConfig.senderString,
              to: renewal.client_email,
              replyTo,
              subject: template.subject,
              html: template.html,
              tenantId: tenant.id,
            });

            await markDispatched(logId, {
              status: clientResult.success ? 'sent' : 'failed',
              errorMessage: clientResult.error || null,
            }, client);

            await client.query(`
              INSERT INTO email_logs (renewal_id, client_name, service, recipient_email, recipient_type, email_type, subject, status, error_message)
              VALUES ($1, $2, $3, $4, 'client', $5, $6, $7, $8)
            `, [
              renewal.id, renewal.client_name, renewal.service, renewal.client_email, `${clientStep.days_before}_day_reminder`,
              template.subject, clientResult.success ? 'sent' : 'failed',
              clientResult.error || null
            ]);

            console.log(`   📧 ${clientStep.days_before}-day reminder → ${renewal.client_email} (${clientResult.success ? '✅' : '❌'})`);

            await client.query(`
              INSERT INTO notifications (role, title, message, type)
              VALUES ('sales', 'Email Sent', $1, 'info')
            `, [`${clientStep.days_before}-day reminder sent for ${renewal.client_name} (${renewal.service}).`]);

            const cliqMsg = `📧 *Client Reminder Sent* (${clientStep.days_before} Days Remaining)\n*Client ID:* ${renewal.unique_id}\n*Client:* ${renewal.client_name}\n*Service:* ${renewal.service}\n*Renewal Date:* ${formatDate(renewal.renewal_date)}\n*Email Sent To:* ${renewal.client_email}`;
            await sendCliqNotification(cliqMsg, true);

            try {
              const { broadcastEvent } = await import('./realtime.js');
              const { rows: updatedRows } = await client.query('SELECT * FROM renewals WHERE id = $1', [renewal.id]);
              if (updatedRows.length > 0) {
                broadcastEvent('renewals_updated', updatedRows[0]);
              }
            } catch (bErr) {
              console.error('Failed to broadcast updated renewal event:', bErr.message);
            }
          }
        }
      }

      // 4. Process Sales/Owner Reminder Steps matching daysLeft
      const salesStep = timelineSteps.find(s => s.days_before === daysLeft && (s.recipients.includes('owner') || s.recipients.includes('sales')));
      if (salesStep) {
        const stepId = salesStep.id || `sales_special_${salesStep.days_before}`;

        const { claimed, logId } = await claimDispatch({
          renewalId: renewal.id,
          cycleKey,
          stepId,
          channel: 'email',
          recipient: recipients.ownerEmail,
          tenantId: tenant.id,
        }, client);

        if (!claimed) {
          console.log(`   ⏭️ Sales reminder ${stepId} already claimed/dispatched for renewal ${renewal.id}. Skipping duplicate.`);
        } else {
          const salesTemplate = salesReminderEmail(emailData);

          const salesResult = await sendEmail({
            from: tenantSenderConfig.senderString,
            to: recipients.ownerEmail || tenantSenderConfig.senderEmail,
            cc: recipients.adminEmails,
            subject: salesTemplate.subject,
            html: salesTemplate.html,
            tenantId: tenant.id,
          });

          await markDispatched(logId, {
            status: salesResult.success ? 'sent' : 'failed',
            errorMessage: salesResult.error || null,
          }, client);

          await client.query(`
            INSERT INTO email_logs (renewal_id, client_name, service, recipient_email, recipient_type, email_type, subject, status, error_message)
            VALUES ($1, $2, $3, $4, 'sales', $5, $6, $7, $8)
          `, [
            renewal.id, renewal.client_name, renewal.service, recipients.ownerEmail, `sales_special_${salesStep.days_before}_day`,
            salesTemplate.subject, salesResult.success ? 'sent' : 'failed',
            salesResult.error || null
          ]);

          await client.query(`
            INSERT INTO notifications (role, title, message, type)
            VALUES ('sales', 'Follow-Up Required', $1, 'warning')
          `, [`Please meet ${renewal.client_name} regarding ${renewal.service} renewal (${salesStep.days_before} days left).`]);

          await sendCliqNotification(
            `⚡ *CST Action Required* (${salesStep.days_before} Days Left)\n*Client ID:* ${renewal.unique_id}\n*Client:* ${renewal.client_name}\n*Service:* ${renewal.service}\n*Action:* Please meet the client regarding upcoming renewal.\n*Email Sent To:* ${recipients.ownerEmail}`,
            true
          );

          console.log(`   ⚡ SALES SPECIAL ${salesStep.days_before}-day → ${recipients.ownerEmail} (CC: ${recipients.adminEmails}) (${salesResult.success ? '✅' : '❌'})`);
        }
      }

      // 5. Notice-Window Alerts (Section 8.2)
      // Alerts at 14, 7, 1 days before notice_deadline
      const { daysUntilNotice, noticeDeadlineStr } = getDaysUntilNotice(renewal.renewal_date, renewal.notice_days, timezone);
      if ([14, 7, 1].includes(daysUntilNotice)) {
        const stepId = `notice_${daysUntilNotice}`;
        const { claimed, logId } = await claimDispatch({
          renewalId: renewal.id,
          cycleKey,
          stepId,
          channel: 'email',
          recipient: recipients.ownerEmail,
          tenantId: tenant.id,
        }, client);

        if (claimed) {
          const noticeTemplate = noticeWindowAlertEmail({
            clientName: renewal.client_name,
            service: renewal.service,
            renewalDate: formatDate(renewal.renewal_date),
            noticeDeadline: formatDate(noticeDeadlineStr),
            daysUntilNotice,
            owner: renewal.owner,
            uniqueId: renewal.unique_id,
            companyName: tenant.company_name,
          });

          const noticeResult = await sendEmail({
            from: tenantSenderConfig.senderString,
            to: recipients.ownerEmail || tenantSenderConfig.senderEmail,
            cc: recipients.adminEmails,
            subject: noticeTemplate.subject,
            html: noticeTemplate.html,
            tenantId: tenant.id,
          });

          await markDispatched(logId, {
            status: noticeResult.success ? 'sent' : 'failed',
            errorMessage: noticeResult.error || null,
          }, client);

          await client.query(`
            INSERT INTO notifications (role, title, message, type)
            VALUES ('sales', 'Notice Window Alert', $1, 'warning')
          `, [`Decide now: renew, renegotiate or cancel with vendor for ${renewal.client_name} (${renewal.service}). Notice deadline in ${daysUntilNotice} days.`]);

          await sendCliqNotification(
            `⚡ *Notice Window Alert* (${daysUntilNotice} Days Left)\n*Client:* ${renewal.client_name}\n*Service:* ${renewal.service}\n*Notice Deadline:* ${formatDate(noticeDeadlineStr)}\n*Action:* Decide now: renew, renegotiate or cancel with vendor.`,
            true
          );

          console.log(`   ⚡ NOTICE ALERT ${daysUntilNotice}-day → ${recipients.ownerEmail} (${noticeResult.success ? '✅' : '❌'})`);
        }
      }
    }

    if (jobRunId) {
      await client.query(
        "UPDATE job_runs SET status = 'completed', finished_at = CURRENT_TIMESTAMP WHERE id = $1",
        [jobRunId]
      );
    }
    console.log(`   ✅ Scheduler run complete.\n`);
  } catch (err) {
    console.error('Scheduler error:', err);
    if (jobRunId) {
      await client.query(
        "UPDATE job_runs SET status = 'failed', finished_at = CURRENT_TIMESTAMP, error = $2 WHERE id = $1",
        [jobRunId, err.message]
      ).catch(() => {});
    }
  } finally {
    if (lockAcquired) {
      await client.query(
        "SELECT pg_advisory_unlock(hashtext('rmt_renewal_scheduler_' || $1))",
        [tenant.id]
      ).catch(() => {});
    }
    client.release();
  }
}

export async function processRenewals(targetTenantId = null) {
  const currentTenantId = targetTenantId || getTenantId();
  if (currentTenantId) {
    const { rows: [tenant] } = await db.query(
      "SELECT id, slug, company_name, timezone, status FROM tenants WHERE id = $1",
      [currentTenantId]
    );
    if (tenant) {
      await processRenewalsForTenant(tenant);
    }
    return;
  }

  const { rows: activeTenants } = await db.query(
    "SELECT id, slug, company_name, timezone, status FROM tenants WHERE status = 'active'"
  );
  for (const tenant of activeTenants) {
    try {
      await runWithTenantContext({ tenantId: tenant.id, tenantSlug: tenant.slug, tenant }, async () => {
        await processRenewalsForTenant(tenant);
      });
    } catch (err) {
      console.error(`Scheduler run error for tenant ${tenant.slug}:`, err.message);
    }
  }
}

/**
 * Dry-run preview generator (Section 6.3b):
 * Evaluates renewals due today and in next 7 days without dispatching any emails.
 */
export async function generateDryRunPreview(tenantId) {
  const { rows: [tenant] } = await db.query(
    `SELECT id, slug, company_name, timezone FROM tenants WHERE id = $1`,
    [tenantId]
  );
  if (!tenant) throw new Error('Tenant not found');

  const timezone = tenant.timezone || 'Asia/Kolkata';
  const { rows: renewals } = await db.query(`
    SELECT * FROM renewals 
    WHERE status IN ('Active', 'Pending Renewal')
      AND is_deleted = FALSE
    ORDER BY renewal_date ASC
  `);

  const dueToday = [];
  const dueNext7Days = [];

  for (const renewal of renewals) {
    const daysLeft = getDaysLeft(renewal.renewal_date, timezone);
    const { daysUntilNotice, noticeDeadlineStr } = getDaysUntilNotice(renewal.renewal_date, renewal.notice_days, timezone);
    const { steps } = await resolveTimelineForRenewal(renewal);

    const renewalItem = {
      id: renewal.id,
      unique_id: renewal.unique_id,
      client_name: renewal.client_name,
      client_email: renewal.client_email,
      service: renewal.service,
      renewal_date: formatDate(renewal.renewal_date),
      days_left: daysLeft,
      stop_email: Boolean(renewal.stop_email),
      notice_deadline: formatDate(noticeDeadlineStr),
      days_until_notice: daysUntilNotice,
    };

    // Evaluate matching steps
    const matchingStep = steps.find(s => s.days_before === daysLeft);
    if (matchingStep || [14, 7, 1].includes(daysUntilNotice)) {
      dueToday.push({
        ...renewalItem,
        action: matchingStep ? `${matchingStep.days_before}-day reminder` : `notice-window alert (${daysUntilNotice}d left)`,
        recipients: matchingStep?.recipients || ['owner', 'dept_admin'],
      });
    }

    if (daysLeft >= 0 && daysLeft <= 7) {
      dueNext7Days.push(renewalItem);
    }
  }

  // Update dry_run_completed_at on tenant
  await db.query(`
    UPDATE tenants SET dry_run_completed_at = CURRENT_TIMESTAMP WHERE id = $1
  `, [tenantId]);

  await db.query(`
    INSERT INTO automation_settings (key, value, updated_at)
    VALUES ('dry_run_completed_at', CURRENT_TIMESTAMP::text, CURRENT_TIMESTAMP)
    ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP
  `);

  return {
    tenant: { id: tenant.id, name: tenant.company_name },
    preview_generated_at: new Date().toISOString(),
    total_active_renewals: renewals.length,
    due_today_count: dueToday.length,
    due_today: dueToday,
    due_next_7_days_count: dueNext7Days.length,
    due_next_7_days: dueNext7Days,
  };
}

/**
 * Daily Digest Email sender for a tenant (Section 8.1):
 * Morning email listing due items, notice deadlines, and overdue invoices.
 */
export async function sendDailyDigest(targetTenantId = null) {
  const currentTenantId = targetTenantId || getTenantId();
  if (!currentTenantId) return;

  const { rows: [tenant] } = await db.query(
    "SELECT id, slug, company_name, timezone FROM tenants WHERE id = $1",
    [currentTenantId]
  );
  if (!tenant) return;

  const timezone = tenant.timezone || 'Asia/Kolkata';
  const todayStr = new Intl.DateTimeFormat('en-IN', { timeZone: timezone, dateStyle: 'medium' }).format(new Date());

  const { rows: activeUsers } = await db.query(
    "SELECT id, email, full_name, role FROM users WHERE is_active = true AND email IS NOT NULL AND email != ''"
  );

  const { rows: upcomingRenewals } = await db.query(`
    SELECT id, client_name, service, renewal_date, owner,
           (renewal_date - CURRENT_DATE) as days_left
    FROM renewals 
    WHERE is_deleted = FALSE 
      AND status IN ('Active', 'Pending Renewal')
      AND renewal_date IS NOT NULL
      AND (renewal_date - CURRENT_DATE) <= 30
    ORDER BY renewal_date ASC
  `);

  const dueList = upcomingRenewals.map(r => ({
    client_name: r.client_name,
    service: r.service,
    renewal_date: formatDate(r.renewal_date),
    days_left: r.days_left,
  }));

  const noticeAlerts = [];
  for (const r of upcomingRenewals) {
    const { daysUntilNotice, noticeDeadlineStr } = getDaysUntilNotice(r.renewal_date, 30, timezone);
    if (daysUntilNotice <= 14 && daysUntilNotice >= 0) {
      noticeAlerts.push({
        client_name: r.client_name,
        service: r.service,
        notice_deadline: formatDate(noticeDeadlineStr),
        days_until_notice: daysUntilNotice,
      });
    }
  }

  const tenantSenderConfig = await getTenantSenderConfig(tenant.id);

  for (const user of activeUsers) {
    const template = dailyDigestEmail({
      userName: user.full_name,
      tenantName: tenant.company_name,
      dateStr: todayStr,
      dueRenewals: dueList,
      noticeAlerts,
      overduePayments: [],
    });

    await sendEmail({
      from: tenantSenderConfig.senderString,
      to: user.email,
      subject: template.subject,
      html: template.html,
      tenantId: tenant.id,
    });
  }
}

async function sendDailyCliqSummaryForTenant(tenant, force = false) {
  const todayStr = new Date().toISOString().split('T')[0];

  if (!force) {
    const { rows: existing } = await db.query(
      "SELECT value FROM automation_settings WHERE key = 'last_cliq_summary_date'"
    );
    if (existing.length > 0 && existing[0].value === todayStr) {
      return;
    }
  }

  console.log(`\n🔔 [${new Date().toISOString()}] Generating Daily Renewal Summary for Zoho Cliq (${tenant.company_name || tenant.slug})...`);
  try {
    const { rows: upcoming } = await db.query(`
      SELECT unique_id, client_name, service, renewal_date, value, owner, status,
             (renewal_date - CURRENT_DATE) as days_left
      FROM renewals 
      WHERE is_deleted = FALSE 
        AND status IN ('Active', 'Pending Renewal')
        AND renewal_date IS NOT NULL
        AND (renewal_date - CURRENT_DATE) <= 30
      ORDER BY renewal_date ASC
      LIMIT 15
    `);

    const { rows: totals } = await db.query(`
      SELECT 
        COUNT(*) FILTER (WHERE status IN ('Active', 'Pending Renewal')) as total_active,
        COUNT(*) FILTER (WHERE status IN ('Active', 'Pending Renewal') AND (renewal_date - CURRENT_DATE) <= 30) as total_expiring_soon,
        COUNT(*) FILTER (WHERE status = 'Expired') as total_expired,
        COALESCE(SUM(CAST(NULLIF(regexp_replace(value::text, '[^0-9.]', '', 'g'), '') AS NUMERIC)) FILTER (WHERE status IN ('Active', 'Pending Renewal')), 0) as total_value
      FROM renewals
      WHERE is_deleted = FALSE
    `);

    const stats = totals[0] || { total_active: 0, total_expiring_soon: 0, total_expired: 0, total_value: 0 };
    const formattedTotalValue = Number(stats.total_value).toLocaleString('en-IN');

    let msg = `📊 *[${tenant.company_name || 'MarsLab'}] Daily Renewal Status Summary*\n`;
    msg += `• *Total Active Renewals:* ${stats.total_active}\n`;
    msg += `• *Due in Next 30 Days:* ${stats.total_expiring_soon}\n`;
    msg += `• *Expired Renewals:* ${stats.total_expired}\n`;
    msg += `• *Total Active Portfolio Value:* ₹${formattedTotalValue}\n`;

    if (upcoming.length > 0) {
      msg += `\n⏰ *Upcoming Renewals (Next 30 Days):*\n`;
      upcoming.forEach((r, idx) => {
        const dateStr = formatDate(r.renewal_date);
        const daysText = r.days_left < 0 ? `Expired (${Math.abs(r.days_left)}d ago)` : `${r.days_left} days left`;
        const valText = parseFloat(r.value || 0).toLocaleString('en-IN');
        msg += `${idx + 1}. *${r.unique_id}* | ${r.client_name} (${r.service})\n   📅 *Due:* ${dateStr} (${daysText}) | 💰 ₹${valText}\n`;
      });
    } else {
      msg += `\n✅ *No renewals due in the next 30 days.*`;
    }

    await sendCliqNotification(msg, false);
    await sendCliqNotification(msg, true);

    await db.query(`
      INSERT INTO automation_settings (key, value, updated_at)
      VALUES ('last_cliq_summary_date', $1, CURRENT_TIMESTAMP)
      ON CONFLICT (tenant_id, key) DO UPDATE SET value = $1, updated_at = CURRENT_TIMESTAMP
    `, [todayStr]);

    console.log(`✅ Daily Cliq summary notification sent successfully for ${tenant.slug} on ${todayStr}.`);
  } catch (err) {
    console.error(`❌ Failed to send daily Cliq summary notification for ${tenant.slug}:`, err.message);
  }
}

export async function sendDailyCliqSummary(force = false, targetTenantId = null) {
  const currentTenantId = targetTenantId || getTenantId();
  if (currentTenantId) {
    const { rows: [tenant] } = await db.query(
      "SELECT id, slug, company_name, timezone FROM tenants WHERE id = $1 AND status = 'active'",
      [currentTenantId]
    );
    if (tenant) {
      await sendDailyCliqSummaryForTenant(tenant, force);
    }
    return;
  }

  const { rows: activeTenants } = await db.query(
    "SELECT id, slug, company_name, timezone FROM tenants WHERE status = 'active'"
  );
  for (const tenant of activeTenants) {
    try {
      await runWithTenantContext({ tenantId: tenant.id, tenantSlug: tenant.slug, tenant }, async () => {
        await sendDailyCliqSummaryForTenant(tenant, force);
      });
    } catch (err) {
      console.error(`Daily Cliq summary error for tenant ${tenant.slug}:`, err.message);
    }
  }
}

/**
 * subscriptionStateMachineRun — M6 state transitions:
 * Checks all tenant subscriptions and applies automatic transitions:
 *   - trialing → trial_expired (when trial_ends_at has passed)
 *   - active/trialing usage counter reconciliation
 * Runs once daily as part of the scheduler.
 */
async function subscriptionStateMachineRun() {
  console.log(`\n📋 [${new Date().toISOString()}] Running subscription state machine check...`);

  try {
    // 1. Expire overdue trials
    const { rows: expiredTrials } = await db.query(`
      SELECT ts.tenant_id, t.slug, t.company_name
      FROM platform.tenant_subscriptions ts
      JOIN marslab_schema.tenants t ON t.id = ts.tenant_id
      WHERE ts.status = 'trialing'
        AND ts.trial_ends_at < CURRENT_TIMESTAMP
    `);

    for (const sub of expiredTrials) {
      console.log(`  ⏱️  Trial expired for tenant: ${sub.slug}`);
      await transitionSubscription(sub.tenant_id, 'trial_expired', {
        note: 'Auto-transitioned by scheduler: trial period ended',
        actorType: 'system',
      });
    }

    // 2. Reconcile usage counters for all active tenants (catch any drift)
    const { rows: activeTenants } = await db.query(`
      SELECT ts.tenant_id
      FROM platform.tenant_subscriptions ts
      WHERE ts.status IN ('trialing', 'active', 'past_due')
    `);

    for (const tenant of activeTenants) {
      recalculateUsage(tenant.tenant_id).catch(e =>
        console.error(`[recalculateUsage] ${tenant.tenant_id}:`, e.message)
      );
    }

    // 3. Handle pending_deletion — schedule deletion after 30 days (emit warning events)
    const { rows: pendingDeletion } = await db.query(`
      SELECT ts.tenant_id, t.slug, ts.pending_deletion_at
      FROM platform.tenant_subscriptions ts
      JOIN marslab_schema.tenants t ON t.id = ts.tenant_id
      WHERE ts.status = 'pending_deletion'
        AND ts.pending_deletion_at <= CURRENT_TIMESTAMP - INTERVAL '30 days'
    `);

    for (const sub of pendingDeletion) {
      console.log(`  🗑️  Tenant ${sub.slug} pending deletion period has expired — transitioning to deleted.`);
      await transitionSubscription(sub.tenant_id, 'deleted', {
        note: 'Auto-transitioned by scheduler: 30-day pending deletion period expired',
        actorType: 'system',
      });
    }

    console.log(`✅ Subscription state machine check complete. Trials expired: ${expiredTrials.length}`);
  } catch (err) {
    console.error('[subscriptionStateMachineRun]', err.message);
  }
}

const FIFTEEN_MIN_MS = 15 * 60 * 1000;

/**
 * cleanupDemoWorkspaces — M7 Demo Sandbox Auto-Cleanup
 * Deletes demo workspaces that have passed their 24-hour expiry.
 * Marks the associated tenant as 'cancelled'.
 */
async function cleanupDemoWorkspaces() {
  try {
    const { rows: expired } = await db.query(`
      SELECT dw.id, dw.tenant_id
      FROM platform.demo_workspaces dw
      WHERE dw.expires_at <= CURRENT_TIMESTAMP
        AND dw.deleted_at IS NULL
    `);

    if (expired.length === 0) return;

    console.log(`\n🗑️  [${new Date().toISOString()}] Cleaning up ${expired.length} expired demo workspace(s)...`);

    for (const demo of expired) {
      try {
        await db.query(
          `UPDATE platform.demo_workspaces SET deleted_at = CURRENT_TIMESTAMP WHERE id = $1`,
          [demo.id]
        );
        await db.query(
          `UPDATE marslab_schema.tenants SET status = 'cancelled' WHERE id = $1`,
          [demo.tenant_id]
        );
        console.log(`   ✅ Demo workspace ${demo.id} cleaned up.`);
      } catch (err) {
        console.error(`   ❌ Failed to clean up demo ${demo.id}:`, err.message);
      }
    }
  } catch (err) {
    console.error('[cleanupDemoWorkspaces]', err.message);
  }
}

export function startScheduler() {
  setTimeout(async () => {
    await processRenewals();
    await sendDailyCliqSummary();
    await subscriptionStateMachineRun(); // M6: State machine check
    await cleanupDemoWorkspaces();       // M7: Demo workspace auto-cleanup

    try {
      const { runDailySweep } = await import('../agent/dailySweep.js');
      await runDailySweep();
    } catch (err) {
      console.error('Error running initial agent daily sweep:', err);
    }

    setInterval(() => {
      processRenewals();
      sendDailyCliqSummary();
    }, FIFTEEN_MIN_MS);

    // Run subscription state machine once per day (24h interval)
    setInterval(() => {
      subscriptionStateMachineRun();
    }, 24 * 60 * 60 * 1000);

    // Run demo cleanup every hour
    setInterval(() => {
      cleanupDemoWorkspaces();
    }, 60 * 60 * 1000);
  }, 3000);

  console.log('🕐 Email & AI Agent scheduler started (runs on startup, then every 15 minutes)');
}
