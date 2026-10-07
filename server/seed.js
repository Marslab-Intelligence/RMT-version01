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
      await db.query(`
        INSERT INTO users (username, email, password, full_name, role, avatar_color, department_id, category_id, tenant_id)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        ON CONFLICT (tenant_id, email) DO UPDATE SET
          full_name = EXCLUDED.full_name,
          role = EXCLUDED.role,
          department_id = COALESCE(users.department_id, EXCLUDED.department_id),
          category_id = COALESCE(users.category_id, EXCLUDED.category_id)
      `, [...user, tenantId]);
    }

    console.log('Baseline demo users verified successfully!');
  } catch (err) {
    console.error('Seed error:', err);
    throw err;
  }
}

// Auto-run if executed directly as entrypoint
if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  seed().then(() => process.exit(0)).catch(() => process.exit(1));
}
