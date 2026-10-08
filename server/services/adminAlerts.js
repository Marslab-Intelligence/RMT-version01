/**
 * adminAlerts.js — tells the Master Console when something sensitive happens to an organisation's Super Admin.
 * It raises a ticket (source = 'system') that support sees in their queue and also emails the platform owners.
 */
import db from '../db.js';

export async function raisePlatformAlert({ tenantId, user = null, subject, description, priority = 'high', category = 'security', ip = null }) {
  try {
    const { rows: [seq] } = await db.query(`SELECT nextval('platform.support_ticket_seq') AS n`);
    const ticketNo = `SUP-${seq.n}`;
    const { rows: [t] } = await db.query(
      `INSERT INTO platform.support_tickets (ticket_no, tenant_id, user_id, user_name, user_email, user_role, category, priority, subject, description, source, status, user_unread, support_unread, contact_ip)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'system','open',FALSE,TRUE,$11) RETURNING id`,
      [ticketNo, tenantId, user?.id ?? null, user?.full_name ?? null, user?.email ?? null, user?.role ?? null, category, priority, String(subject).slice(0, 200), description, ip]);
    await db.query(`INSERT INTO platform.support_messages (ticket_id, author_type, author_name, body) VALUES ($1,'system','RMT',$2)`, [t.id, description]);
    // Email the platform owners (best effort: the ticket is the source of truth)
    try {
      const { rows: owners } = await db.query(`SELECT email FROM platform.master_admins WHERE is_active = TRUE AND role = 'owner'`);
      if (owners.length) {
        const { sendEmail } = await import('./emailService.js');
        const html = `<div style="font-family:Arial,sans-serif;max-width:560px"><h3 style="color:#7a2a86">${String(subject).replace(/</g, '&lt;')}</h3><p style="white-space:pre-wrap">${String(description).replace(/</g, '&lt;')}</p><p style="color:#6b6280;font-size:12px">Ticket ${ticketNo} is in the Master Console, Support Tickets.</p></div>`;
        for (const o of owners) await sendEmail({ to: o.email, subject: `[RMT alert] ${subject}`, html }).catch(() => {});
      }
    } catch (e) { console.error('[platform alert email]', e.message); }
    return ticketNo;
  } catch (err) {
    console.error('[platform alert]', err.message);
    return null;
  }
}
