import db from '../db.js';
import { sendEmail, getTenantSenderConfig } from './emailService.js';
import { sendCliqNotification } from './cliqService.js';
import {
  clientReminderEmail,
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
import { recalculateUsage, invalidatePlanCache } from './planService.js';
import { resolveEmailTemplate, expiryPhraseFor, CLIENT_TEMPLATE_KEY, INTERNAL_TEMPLATE_KEY } from './templateManager.js';

export function getDaysLeft(renewalDate, timezone = 'Asia/Kolkata') {
  if (!renewalDate) return 9999;
  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date());
  const today = new Date(todayStr + 'T00:00:00Z');
  const renewalStr = renewalDate instanceof Date
    ? new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(renewalDate)
    : String(renewalDate).split('T')[0];
  const renewal = new Date(renewalStr + 'T00:00:00Z');
  const diff = renewal.getTime() - today.getTime();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

export function getDaysUntilNotice(renewalDate, noticeDays = 30, timezone = 'Asia/Kolkata') {
  if (!renewalDate) return { daysUntilNotice: 9999, noticeDeadlineStr: '' };
  const renewalStr = renewalDate instanceof Date
    ? new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(renewalDate)
    : String(renewalDate).split('T')[0];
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
  const tenantId = renewal.tenant_id;
  let adminEmails = '';
  if (renewal.department_id) {
    const { rows: admins } = await client.query(
      tenantId
        ? `SELECT email FROM users WHERE tenant_id = $1 AND is_active = true AND (role = 'super_admin' OR (role = 'dept_admin' AND department_id = $2))`
        : `SELECT email FROM users WHERE is_active = true AND (role = 'super_admin' OR (role = 'dept_admin' AND department_id = $1))`,
      tenantId ? [tenantId, renewal.department_id] : [renewal.department_id]
    );
    adminEmails = admins.map(a => a.email).filter(Boolean).join(',');
  }
  if (!adminEmails) {
    const { rows: superAdmins } = await client.query(
      tenantId
        ? `SELECT email FROM users WHERE tenant_id = $1 AND is_active = true AND role = 'super_admin'`
        : `SELECT email FROM users WHERE is_active = true AND role = 'super_admin'`,
      tenantId ? [tenantId] : []
    );
    adminEmails = superAdmins.map(a => a.email).filter(Boolean).join(',');
  }

  let ownerEmail = renewal.sales_email;
  if (!ownerEmail && renewal.owner) {
    const { rows: ownerUser } = await client.query(
      tenantId
        ? `SELECT email FROM users WHERE tenant_id = $1 AND is_active = true AND (full_name ILIKE $2 OR username ILIKE $2) LIMIT 1`
        : `SELECT email FROM users WHERE is_active = true AND (full_name ILIKE $1 OR username ILIKE $1) LIMIT 1`,
      tenantId ? [tenantId, renewal.owner] : [renewal.owner]
    );
    if (ownerUser.length > 0) ownerEmail = ownerUser[0].email;
  }

  // The department of the renewal is who gets copied/alerted (there is no sales rep role).
  let departmentEmails = '';
  if (renewal.department_id) {
    const { rows: deptUsers } = await client.query(
      tenantId
        ? `SELECT email FROM users WHERE tenant_id = $1 AND is_active = true AND department_id = $2 AND role IN ('dept_admin', 'user')`
        : `SELECT email FROM users WHERE is_active = true AND department_id = $1 AND role IN ('dept_admin', 'user')`,
      tenantId ? [tenantId, renewal.department_id] : [renewal.department_id]
    );
    departmentEmails = deptUsers.map(u => u.email).filter(Boolean).join(',');
  }

  return {
    adminEmails: adminEmails || '',
    ownerEmail: ownerEmail || adminEmails || '',
    departmentEmails,
  };
}

// Timelines saved before the "Sales Rep" recipient was retired use 'owner'/'sales'; both now mean the department.
const wantsDepartment = (step) => (step.recipients || []).some(r => ['department', 'owner', 'sales'].includes(r));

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
      `SELECT value FROM automation_settings WHERE tenant_id = $1 AND key = 'email_automation'`,
      [tenant.id]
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

    // Super Admin can pick the time of day reminders go out. Before that time (in the tenant's
    // timezone) client/owner reminders wait; a one-per-day claim guards against duplicates after it.
    const { rows: sendTimeRows } = await client.query(
      `SELECT value FROM automation_settings WHERE tenant_id = $1 AND key = 'send_time'`,
      [tenant.id]
    );
    const sendTime = sendTimeRows[0]?.value || null;
    const nowLocal = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
    const sendWindowOpen = !sendTime || nowLocal >= sendTime;
    if (!sendWindowOpen) {
      console.log(`   ⏳ Reminder send time for ${tenant.slug} is ${sendTime} (${timezone}); it is ${nowLocal}. Holding client/owner reminders.`);
    }

    // D-04: The scheduler must NEVER overwrite human-set renewal_confirmation or status to 'Renewed'
    const { rows: renewals } = await client.query(`
      SELECT * FROM renewals 
      WHERE tenant_id = $1
        AND status IN ('Active', 'Pending Renewal')
        AND is_deleted = FALSE
    `, [tenant.id]);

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
              cc: recipients.departmentEmails || undefined,
              subject: expiredTemplate.subject,
              html: expiredTemplate.html,
              tenantId: tenant.id,
            });
            console.log(`   📧 Expiry alert → Admin(s): ${recipients.adminEmails} | Department: ${recipients.departmentEmails} (${emailResult.success ? '✅' : '❌ ' + emailResult.error})`);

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
      const clientStep = sendWindowOpen ? timelineSteps.find(s => s.days_before === daysLeft && s.recipients.includes('client')) : null;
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
            const stepTemplateKey = (clientStep.template && clientStep.template !== 'client_mail')
              ? clientStep.template
              : (Number(clientStep.days_before) === 0 ? 'renewal_stage_0d' : `renewal_stage_${clientStep.days_before}d`);

            const customTpl = (await resolveEmailTemplate(stepTemplateKey, {
              clientName: renewal.client_name,
              serviceName: renewal.service,
              productName: renewal.product || '',
              description: renewal.description || '',
              renewalDate: emailData.renewalDate,
              daysRemaining: String(daysLeft),
              expiryPhrase: expiryPhraseFor(daysLeft),
              amount: renewal.renewal_cost ? `₹${Number(renewal.renewal_cost).toLocaleString('en-IN')}` : '',
              companyName: tenant.company_name,
              assignedUser: renewal.owner_name || tenant.company_name,
              assignedEmail: recipients.ownerEmail || '',
              paymentLink: unsubscribeUrl || '',
            }, tenant.id)) || (await resolveEmailTemplate(CLIENT_TEMPLATE_KEY, {
              clientName: renewal.client_name,
              serviceName: renewal.service,
              productName: renewal.product || '',
              description: renewal.description || '',
              renewalDate: emailData.renewalDate,
              daysRemaining: String(daysLeft),
              expiryPhrase: expiryPhraseFor(daysLeft),
              amount: renewal.renewal_cost ? `₹${Number(renewal.renewal_cost).toLocaleString('en-IN')}` : '',
              companyName: tenant.company_name,
              assignedUser: renewal.owner_name || tenant.company_name,
              assignedEmail: recipients.ownerEmail || '',
              paymentLink: unsubscribeUrl || '',
            }, tenant.id));

            const fallbackTpl = clientReminderEmail({
              ...emailData,
              companyName: tenant.company_name,
              unsubscribeUrl,
            });

            const templateSubject = customTpl?.subject || fallbackTpl.subject;
            const templateHtml = customTpl?.html || fallbackTpl.html;
            const ccList = [
              ...(customTpl?.ccEmails || []),
              ...(wantsDepartment(clientStep) ? recipients.departmentEmails.split(',') : []),
            ].map(e => e.trim()).filter(Boolean);
            const templateCc = ccList.length > 0 ? [...new Set(ccList)].join(',') : undefined;

            const replyTo = recipients.ownerEmail || tenantSenderConfig.senderEmail;
            const clientResult = await sendEmail({
              from: tenantSenderConfig.senderString,
              to: renewal.client_email,
              cc: templateCc,
              replyTo,
              subject: templateSubject,
              html: templateHtml,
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
              templateSubject, clientResult.success ? 'sent' : 'failed',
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

      // 4. Notice-Window Alerts (Section 8.2) — sent to the renewal's department
      // Alerts at 14, 7, 1 days before notice_deadline
      const { daysUntilNotice, noticeDeadlineStr } = getDaysUntilNotice(renewal.renewal_date, renewal.notice_days, timezone);
      if ([14, 7, 1].includes(daysUntilNotice)) {
        const stepId = `notice_${daysUntilNotice}`;
        const noticeTo = recipients.departmentEmails || recipients.adminEmails || tenantSenderConfig.senderEmail;
        const noticeToSet = new Set(noticeTo.split(',').map(e => e.trim().toLowerCase()));
        const noticeCc = recipients.departmentEmails
          ? recipients.adminEmails.split(',').filter(e => e && !noticeToSet.has(e.trim().toLowerCase())).join(',') || undefined
          : undefined;
        const { claimed, logId } = await claimDispatch({
          renewalId: renewal.id,
          cycleKey,
          stepId,
          channel: 'email',
          recipient: noticeTo,
          tenantId: tenant.id,
        }, client);

        if (claimed) {
          const noticeFallback = noticeWindowAlertEmail({
            clientName: renewal.client_name,
            service: renewal.service,
            renewalDate: formatDate(renewal.renewal_date),
            noticeDeadline: formatDate(noticeDeadlineStr),
            daysUntilNotice,
            owner: renewal.owner,
            uniqueId: renewal.unique_id,
            companyName: tenant.company_name,
          });

          const internalTpl = await resolveEmailTemplate(INTERNAL_TEMPLATE_KEY, {
            clientName: renewal.client_name,
            serviceName: renewal.service,
            productName: renewal.product || '',
            renewalDate: formatDate(renewal.renewal_date),
            noticeDeadline: formatDate(noticeDeadlineStr),
            daysUntilNotice: String(daysUntilNotice),
            daysRemaining: String(daysLeft),
            amount: renewal.renewal_cost ? `₹${Number(renewal.renewal_cost).toLocaleString('en-IN')}` : '',
            companyName: tenant.company_name,
          }, tenant.id);
          const noticeTemplate = {
            subject: internalTpl?.subject || noticeFallback.subject,
            html: internalTpl?.html || noticeFallback.html,
          };
          const noticeCcList = [noticeCc, ...(internalTpl?.ccEmails || [])].filter(Boolean).join(',') || undefined;

          const noticeResult = await sendEmail({
            from: tenantSenderConfig.senderString,
            to: noticeTo,
            cc: noticeCcList,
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

          console.log(`   ⚡ NOTICE ALERT ${daysUntilNotice}-day → ${noticeTo} (${noticeResult.success ? '✅' : '❌'})`);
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
    WHERE tenant_id = $1
      AND status IN ('Active', 'Pending Renewal')
      AND is_deleted = FALSE
    ORDER BY renewal_date ASC
  `, [tenantId]);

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
        recipients: matchingStep ? matchingStep.recipients.map(r => (['owner', 'sales'].includes(r) ? 'department' : r)) : ['department'],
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
    INSERT INTO automation_settings (tenant_id, key, value, updated_at)
    VALUES ($1, 'dry_run_completed_at', CURRENT_TIMESTAMP::text, CURRENT_TIMESTAMP)
    ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP
  `, [tenantId]);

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

  // Check if email automation is stopped for this tenant
  const { rows: settings } = await db.query(
    "SELECT value FROM automation_settings WHERE tenant_id = $1 AND key = 'email_automation'",
    [tenant.id]
  );
  const isRunning = settings.length > 0 ? settings[0].value === 'start' : false;
  if (!isRunning) {
    console.log(`   🚫 Email automation is currently STOPPED for ${tenant.slug}. Skipping daily digest.`);
    return;
  }

  const timezone = tenant.timezone || 'Asia/Kolkata';
  const todayStr = new Intl.DateTimeFormat('en-IN', { timeZone: timezone, dateStyle: 'medium' }).format(new Date());

  const { rows: activeUsers } = await db.query(
    "SELECT id, email, full_name, role FROM users WHERE tenant_id = $1 AND is_active = true AND email IS NOT NULL AND email != ''",
    [tenant.id]
  );

  const { rows: upcomingRenewals } = await db.query(`
    SELECT id, client_name, service, renewal_date, owner,
           (renewal_date - CURRENT_DATE) as days_left
    FROM renewals 
    WHERE tenant_id = $1
      AND is_deleted = FALSE 
      AND status IN ('Active', 'Pending Renewal')
      AND renewal_date IS NOT NULL
      AND (renewal_date - CURRENT_DATE) <= 30
    ORDER BY renewal_date ASC
  `, [tenant.id]);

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
      "SELECT value FROM automation_settings WHERE tenant_id = $1 AND key = 'last_cliq_summary_date'",
      [tenant.id]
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
      WHERE tenant_id = $1
        AND is_deleted = FALSE 
        AND status IN ('Active', 'Pending Renewal')
        AND renewal_date IS NOT NULL
        AND (renewal_date - CURRENT_DATE) <= 30
      ORDER BY renewal_date ASC
      LIMIT 15
    `, [tenant.id]);

    const { rows: totals } = await db.query(`
      SELECT 
        COUNT(*) FILTER (WHERE status IN ('Active', 'Pending Renewal')) as total_active,
        COUNT(*) FILTER (WHERE status IN ('Active', 'Pending Renewal') AND (renewal_date - CURRENT_DATE) <= 30) as total_expiring_soon,
        COUNT(*) FILTER (WHERE status = 'Expired') as total_expired,
        COALESCE(SUM(CAST(NULLIF(regexp_replace(value::text, '[^0-9.]', '', 'g'), '') AS NUMERIC)) FILTER (WHERE status IN ('Active', 'Pending Renewal')), 0) as total_value
      FROM renewals
      WHERE tenant_id = $1 AND is_deleted = FALSE
    `, [tenant.id]);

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
      INSERT INTO automation_settings (tenant_id, key, value, updated_at)
      VALUES ($1, 'last_cliq_summary_date', $2, CURRENT_TIMESTAMP)
      ON CONFLICT (tenant_id, key) DO UPDATE SET value = $2, updated_at = CURRENT_TIMESTAMP
    `, [tenant.id, todayStr]);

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

    // 4. Apply approved scheduled plan upgrades/downgrades whose current plan period has completed
    const appliedPlans = await applyScheduledPlanChanges();

    console.log(`✅ Subscription state machine check complete. Trials expired: ${expiredTrials.length}, Scheduled plans applied: ${appliedPlans}`);
  } catch (err) {
    console.error('[subscriptionStateMachineRun]', err.message);
  }
}

/**
 * applyScheduledPlanChanges — Activates approved scheduled plan upgrades/downgrades
 * when the tenant's current plan period completes (current_period_end <= CURRENT_TIMESTAMP
 * or downgrade_effective_at <= CURRENT_TIMESTAMP).
 */
export async function applyScheduledPlanChanges() {
  try {
    const { rows: readySubscriptions } = await db.query(`
      SELECT ts.*, t.slug, t.company_name,
             p.name AS current_plan_name, p.display_name AS current_plan_display_name,
             sp.name AS scheduled_plan_name, sp.display_name AS scheduled_plan_display_name,
             sp.price_monthly AS scheduled_price_monthly, sp.price_yearly AS scheduled_price_yearly
      FROM platform.tenant_subscriptions ts
      JOIN marslab_schema.tenants t ON t.id = ts.tenant_id
      JOIN platform.plans p ON p.id = ts.plan_id
      JOIN platform.plans sp ON sp.id = ts.scheduled_plan_id
      WHERE ts.scheduled_plan_id IS NOT NULL
        AND (
          (ts.current_period_end IS NOT NULL AND ts.current_period_end <= CURRENT_TIMESTAMP)
          OR (ts.downgrade_effective_at IS NOT NULL AND ts.downgrade_effective_at <= CURRENT_TIMESTAMP)
        )
    `);

    if (readySubscriptions.length === 0) return 0;

    console.log(`\n🚀 [${new Date().toISOString()}] Applying ${readySubscriptions.length} scheduled plan change(s) whose current plan completed...`);

    let appliedCount = 0;
    for (const sub of readySubscriptions) {
      const client = await db.connect();
      try {
        await client.query('BEGIN');

        const newCycle = sub.scheduled_billing_cycle || sub.billing_cycle || 'monthly';
        const start = new Date();
        const end = new Date(start.getTime() + (newCycle === 'yearly' ? 365 : 30) * 86400000);

        await client.query(`
          UPDATE platform.tenant_subscriptions
          SET plan_id = scheduled_plan_id,
              billing_cycle = $2,
              status = 'active',
              current_period_start = $3,
              current_period_end = $4,
              scheduled_plan_id = NULL,
              scheduled_billing_cycle = NULL,
              downgrade_effective_at = NULL,
              active_request_id = NULL,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = $1
        `, [sub.id, newCycle, start, end]);

        // Mark corresponding approved plan change requests as applied
        await client.query(`
          UPDATE platform.plan_change_requests
          SET status = 'applied', updated_at = CURRENT_TIMESTAMP
          WHERE tenant_id = $1 AND status = 'approved' AND target_plan_id = $2
        `, [sub.tenant_id, sub.scheduled_plan_id]);

        // Record audit event
        await client.query(`
          INSERT INTO platform.subscription_events (
            tenant_id, sub_id, event_type, old_status, new_status, actor_type, note, payload
          ) VALUES ($1, $2, 'plan_changed', 'active', 'active', 'system', $3, $4)
        `, [
          sub.tenant_id,
          sub.id,
          `New plan (${sub.scheduled_plan_display_name}) started automatically after previous plan (${sub.current_plan_display_name}) completed.`,
          JSON.stringify({
            previousPlan: sub.current_plan_name,
            newPlan: sub.scheduled_plan_name,
            billingCycle: newCycle,
            periodStart: start,
            periodEnd: end,
          })
        ]);

        await client.query('COMMIT');
        invalidatePlanCache(sub.tenant_id);
        appliedCount++;
        console.log(`   ✅ Tenant ${sub.slug} successfully transitioned to ${sub.scheduled_plan_name} plan.`);
      } catch (err) {
        await client.query('ROLLBACK');
        console.error(`   ❌ Failed to apply scheduled plan for tenant ${sub.slug}:`, err.message);
      } finally {
        client.release();
      }
    }
    return appliedCount;
  } catch (err) {
    console.error('[applyScheduledPlanChanges]', err.message);
    return 0;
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

/**
 * checkSubscriptionRenewals — M8 Plan-Renewal Reminders Engine
 * Reminds super admins of upcoming subscription renewals:
 *   - Yearly plans: 30, 15, 7, 3, 0 days before current_period_end
 *   - Monthly plans: 7, 3, 0 days before current_period_end
 * Idempotent via platform.payment_reminders_log.
 */
export async function checkSubscriptionRenewals() {
  try {
    const { rows: subs } = await db.query(`
      SELECT
        ts.id AS sub_id, ts.tenant_id, ts.billing_cycle, ts.current_period_end, ts.auto_renew,
        t.company_name, t.slug, COALESCE(t.timezone, 'Asia/Kolkata') AS timezone,
        p.name AS plan_name, p.display_name AS plan_display_name,
        p.price_monthly, p.price_yearly
      FROM platform.tenant_subscriptions ts
      JOIN marslab_schema.tenants t ON t.id = ts.tenant_id
      JOIN platform.plans p ON p.id = ts.plan_id
      WHERE ts.status IN ('active', 'trialing')
        AND ts.current_period_end IS NOT NULL
        AND t.status != 'cancelled'
    `);

    for (const sub of subs) {
      const daysLeft = getDaysLeft(sub.current_period_end, sub.timezone);
      const isYearly = sub.billing_cycle === 'yearly';
      const triggers = isYearly ? [30, 15, 7, 3, 0] : [7, 3, 0];

      if (!triggers.includes(daysLeft)) continue;

      const reminderType = `${sub.billing_cycle}_${daysLeft}`;
      const periodEndStr = sub.current_period_end instanceof Date
        ? new Intl.DateTimeFormat('en-CA', { timeZone: sub.timezone }).format(sub.current_period_end)
        : String(sub.current_period_end).split('T')[0];

      // Find tenant super admin email
      const { rows: superAdmins } = await db.query(`
        SELECT email, full_name
        FROM marslab_schema.users
        WHERE tenant_id = $1 AND role = 'super_admin' AND is_active = TRUE
        ORDER BY created_at ASC
        LIMIT 1
      `, [sub.tenant_id]);

      if (superAdmins.length === 0) continue;
      const admin = superAdmins[0];

      // Atomic claim via unique index on platform.payment_reminders_log
      const { rowCount } = await db.query(`
        INSERT INTO platform.payment_reminders_log (
          tenant_id, reminder_type, period_end_date, recipient_email
        ) VALUES ($1, $2, $3, $4)
        ON CONFLICT (tenant_id, reminder_type, period_end_date) DO NOTHING
      `, [sub.tenant_id, reminderType, periodEndStr, admin.email]);

      if (rowCount === 0) {
        // Already dispatched
        continue;
      }

      console.log(`📨 [Subscription Reminder] Sending ${reminderType} to ${admin.email} for ${sub.company_name}`);

      const amountDue = isYearly ? sub.price_yearly : sub.price_monthly;
      const subject = daysLeft === 0
        ? `Action Required: Your RMT ${sub.plan_display_name} subscription renews today`
        : `Reminder: Your RMT ${sub.plan_display_name} subscription renews in ${daysLeft} days`;

      const bodyHtml = `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
          <h2 style="color: #4f46e5;">Plan Renewal Notice</h2>
          <p>Hello ${admin.full_name || 'Admin'},</p>
          <p>Your subscription to <strong>${sub.plan_display_name} (${sub.billing_cycle})</strong> for <strong>${sub.company_name}</strong> will renew on <strong>${periodEndStr}</strong>.</p>
          <table style="width: 100%; border-collapse: collapse; margin: 20px 0; background: #f8fafc; border-radius: 8px; overflow: hidden;">
            <tr style="border-bottom: 1px solid #e2e8f0;">
              <td style="padding: 12px; font-weight: 600;">Plan:</td>
              <td style="padding: 12px;">${sub.plan_display_name}</td>
            </tr>
            <tr style="border-bottom: 1px solid #e2e8f0;">
              <td style="padding: 12px; font-weight: 600;">Renewal Amount:</td>
              <td style="padding: 12px;">₹${Number(amountDue).toLocaleString('en-IN')} (plus 18% GST)</td>
            </tr>
            <tr style="border-bottom: 1px solid #e2e8f0;">
              <td style="padding: 12px; font-weight: 600;">Auto-Renew:</td>
              <td style="padding: 12px;">${sub.auto_renew ? 'Enabled' : 'Disabled'}</td>
            </tr>
            <tr>
              <td style="padding: 12px; font-weight: 600;">Days Remaining:</td>
              <td style="padding: 12px; font-weight: bold; color: ${daysLeft <= 3 ? '#dc2626' : '#2563eb'};">${daysLeft} days</td>
            </tr>
          </table>
          <p>To manage your subscription, download GST invoices, or update your payment method, visit the billing portal:</p>
          <p><a href="/billing" style="display: inline-block; background: #4f46e5; color: white; padding: 10px 20px; text-decoration: none; border-radius: 6px; font-weight: 600;">View Billing & Invoices</a></p>
        </div>
      `;

      try {
        await sendEmail({
          to: admin.email,
          subject,
          html: bodyHtml,
          tenantId: sub.tenant_id,
        });
      } catch (err) {
        console.error(`[Subscription Reminder Send Error] ${err.message}`);
      }
    }
  } catch (err) {
    console.error('[checkSubscriptionRenewals]', err.message);
  }
}

export function startScheduler() {
  setTimeout(async () => {
    await processRenewals();
    await sendDailyCliqSummary();
    await subscriptionStateMachineRun(); // M6: State machine check
    await cleanupDemoWorkspaces();       // M7: Demo workspace auto-cleanup
    await checkSubscriptionRenewals();   // M8: Plan renewal reminders check

    try {
      const { runDailySweep } = await import('../agent/dailySweep.js');
      await runDailySweep();
    } catch (err) {
      console.error('Error running initial agent daily sweep:', err);
    }

    const runFinanceSync = () => import('./finance/sync.js').then((m) => m.syncAllTenants()).catch((e) => console.error('[finance sync]', e.message));
    runFinanceSync();
    const runCeoBriefs = () => import('./ceoCompare.js').then((m) => m.sendMonthlyBriefs()).catch((e) => console.error('[ceo brief]', e.message));
    runCeoBriefs();
    const runIntel = () => import('./renewalIntel/service.js').then((m) => m.recomputeAllTenants()).catch((e) => console.error('[renewal intel]', e.message));
    runIntel();
    const runHub = () => import('./integrations/hub.js').then((m) => m.runDueConnectors()).catch((e) => console.error('[integration hub]', e.message));
    runHub();
    const runDots = () => import('../agent/dotEngine.js').then((m) => m.runDueDots()).catch((e) => console.error('[dots]', e.message));
    runDots();
    const runWeekly = () => import('./renewalIntel/weekly.js').then((m) => m.runWeeklySummaries()).catch((e) => console.error('[weekly summary]', e.message));
    const runDigest = () => import('./notify/engine.js').then((m) => m.runDigestsAllTenants()).catch((e) => console.error('[digests]', e.message));
    setInterval(() => {
      processRenewals();
      sendDailyCliqSummary();
      runFinanceSync();
      runCeoBriefs();
      runIntel();
      runHub();
      runDigest();
      runWeekly();
      runDots();
      applyScheduledPlanChanges();
    }, FIFTEEN_MIN_MS);

    // Run subscription state machine once per day (24h interval)
    setInterval(() => {
      subscriptionStateMachineRun();
      checkSubscriptionRenewals();
    }, 24 * 60 * 60 * 1000);

    // Run demo cleanup every hour
    setInterval(() => {
      cleanupDemoWorkspaces();
    }, 60 * 60 * 1000);
  }, 3000);

  console.log('🕐 Email & AI Agent scheduler started (runs on startup, then every 15 minutes)');
}
