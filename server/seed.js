import bcrypt from 'bcryptjs';
import db, { initDb } from './db.js';

export async function seed() {
  // SECURITY: refuse to run against production — see server/seed1000Dummy.js
  // for why (real-looking committed accounts with weak passwords).
  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to run: NODE_ENV=production. This seeds demo accounts with weak, publicly-committed passwords.');
    process.exit(1);
  }
  await initDb();
  
  try {
    console.log('Ensuring baseline demo users exist idempotently...');
    const salt = await bcrypt.genSalt(10);
    const salesPassword = await bcrypt.hash('sales123', salt);
    const adminPassword = await bcrypt.hash('admin123', salt);

    // initDb() has already seeded the Software department + its starting
    // categories by this point — reuse them for the demo dept_admin/user.
    const { rows: softwareDepts } = await db.query("SELECT id FROM departments WHERE slug = 'software-renewals'");
    const softwareDept = softwareDepts[0];
    const { rows: categories } = softwareDept
      ? await db.query('SELECT id FROM categories WHERE department_id = $1 ORDER BY id ASC', [softwareDept.id])
      : { rows: [] };

    const users = [
      ['ranjithkumar.v@marslab.work', 'ranjithkumar.v@marslab.work', salesPassword, 'Ranjith Kumar', 'user', '#3b82f6', softwareDept?.id ?? null, categories[0]?.id ?? null],
      ['sakthivel.k@marslab.work', 'sakthivel.k@marslab.work', salesPassword, 'Sakthivel K', 'user', '#10b981', softwareDept?.id ?? null, categories[1]?.id ?? categories[0]?.id ?? null],
      ['sameerulrahman.f@marslab.work', 'sameerulrahman.f@marslab.work', adminPassword, 'Sameerul Rahman', 'super_admin', '#f59e0b', null, null]
    ];

    const { rows: [primaryTenant] } = await db.query("SELECT id FROM tenants ORDER BY created_at ASC LIMIT 1");
    const tenantId = primaryTenant?.id;

    for (const user of users) {
      const email = user[1];
      const fullName = user[3];
      const role = user[4];
      const { rows: inserted } = await db.query(`
        INSERT INTO users (username, email, password, full_name, role, avatar_color, department_id, category_id, tenant_id)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        ON CONFLICT (tenant_id, email) DO UPDATE SET
          full_name = EXCLUDED.full_name,
          role = EXCLUDED.role,
          department_id = COALESCE(users.department_id, EXCLUDED.department_id),
          category_id = COALESCE(users.category_id, EXCLUDED.category_id)
        RETURNING id
      `, [...user, tenantId]);

      const userId = inserted[0]?.id;
      if (userId) {
        const tmpl = role === 'dept_admin' ? 'risk_guardian' : role === 'user' ? 'sales_closer' : 'executive_velocity';
        const widgets = role === 'dept_admin'
          ? ['kpi_priority_pulse', 'table_overdue_contracts', 'table_pending_approvals', 'chart_status_breakdown', 'chart_monthly_trend']
          : role === 'user'
          ? ['kpi_pipeline_health', 'kpi_priority_pulse', 'table_action_queue', 'table_due_this_week', 'chart_status_breakdown']
          : ['kpi_revenue_velocity', 'kpi_priority_pulse', 'chart_monthly_trend', 'chart_service_distribution', 'table_action_queue'];

        const dashboardConfig = {
          templateName: tmpl === 'risk_guardian' ? 'Operations & Risk Guardian' : tmpl === 'sales_closer' ? 'Sales Quota & Pipeline Closer' : 'Executive Velocity',
          themeAccent: role === 'dept_admin' ? 'amber' : role === 'user' ? 'indigo' : 'brand',
          density: role === 'dept_admin' ? 'compact' : 'comfortable',
          widgets,
          customTitle: `${fullName}'s Custom Workspace`,
          quickFilters: { dateRange: 'all', status: 'all' },
        };

        await db.query(`
          INSERT INTO user_dashboard_configs (user_id, tenant_id, is_enabled, active_template, layout_config, updated_at)
          VALUES ($1, $2, FALSE, $3, $4, CURRENT_TIMESTAMP)
          ON CONFLICT (user_id) DO UPDATE SET
            is_enabled = EXCLUDED.is_enabled,
            active_template = EXCLUDED.active_template,
            layout_config = EXCLUDED.layout_config,
            updated_at = CURRENT_TIMESTAMP
        `, [userId, tenantId, tmpl, JSON.stringify(dashboardConfig)]).catch(() => {});
      }
    }

    console.log('Baseline demo users and custom dashboards verified successfully!');
  } catch (err) {
    console.error('Seed error:', err);
    throw err;
  }
}

// Auto-run if executed directly as entrypoint
if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  seed().then(() => process.exit(0)).catch(() => process.exit(1));
}
