import db from '../../db.js';
import { runWithTenantContext } from '../../context/tenantContext.js';
import { buildExecutiveSummary, summaryHtml } from './executive.js';
import { notify } from '../notify/engine.js';

/** Mondays from 8am: one summary per admin (the notification engine dedupes, so the 15-minute ticks are safe). */
export async function runWeeklySummaries(now = new Date()) {
  if (now.getDay() !== 1 || now.getHours() < 8) return 0;
  const { rows: tenants } = await db.query("SELECT id, slug FROM tenants WHERE status = 'active'");
  let sent = 0;
  for (const t of tenants) {
    try {
      await runWithTenantContext({ tenantId: t.id, tenantSlug: t.slug }, async () => {
        const { rows: admins } = await db.query(`SELECT id FROM users WHERE is_active AND role IN ('super_admin','dept_admin')`);
        if (!admins.length) return;
        const s = await buildExecutiveSummary({ role: 'super_admin', tenantId: t.id }, null, { days: 7 });
        if (!s.exposure.openCount && !s.exposure.lapsedCount) return;
        const r = await notify('weekly_summary', { userIds: admins.map(a => a.id), link: '/intelligence?tab=executive', vars: { headline: s.headline, html: summaryHtml(s) }, dedupeKey: 'weekly' });
        sent += r.delivered.inapp;
      });
    } catch (e) { console.error(`[weekly summary] ${t.slug}: ${e.message}`); }
  }
  return sent;
}
