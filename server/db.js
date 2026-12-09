import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import { getTenantContext } from './context/tenantContext.js';
const { Pool } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// D-20: Force Postgres DATE (OID 1082) to parse as raw 'YYYY-MM-DD' string
// rather than JavaScript Date object (which causes local midnight timezone skew)
pg.types.setTypeParser(1082, (val) => val);

// SECURITY: the hardcoded fallbacks below (marslab_user/marslab123/etc.) are
// fine for a quick local/dev boot but must never be silently used in
// production or staging — refuse to start instead of connecting with known, weak
// default credentials.
if ((process.env.NODE_ENV === 'production' || process.env.NODE_ENV === 'staging') && process.env.DEMO_MODE !== 'true' && process.env.ALLOW_DEV_CREDENTIALS !== 'true') {
  const missing = ['PGUSER', 'PGPASSWORD', 'PGDATABASE', 'PGHOST'].filter((k) => !process.env[k]);
  if (missing.length > 0) {
    throw new Error(
      `Missing required production database environment variable(s): ${missing.join(', ')}. Refusing to start with default credentials.`
    );
  }
  if (process.env.PGPASSWORD === 'marslab123' || process.env.PGUSER === 'marslab_user') {
    throw new Error(
      'Default development credentials (marslab_user/marslab123) are strictly forbidden in production/staging environments.'
    );
  }
}

const pool = new Pool({
  user: process.env.PGUSER || 'marslab_user',
  host: process.env.PGHOST || 'localhost',
  database: process.env.PGDATABASE || 'marslab_db',
  password: process.env.PGPASSWORD || 'marslab123',
  port: process.env.PGPORT ? parseInt(process.env.PGPORT) : 5432,
  options: '-c search_path=marslab_schema,public',
  connectionTimeoutMillis: 2500,
  allowExitOnIdle: process.env.NODE_ENV === 'test',
});


export const initDb = async () => {
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock(771427025)');
    await client.query(`
      CREATE SCHEMA IF NOT EXISTS marslab_schema;
      CREATE SCHEMA IF NOT EXISTS client_tracking_schema;

      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username VARCHAR(255) UNIQUE NOT NULL,
        email VARCHAR(255) UNIQUE NOT NULL,
        password VARCHAR(255) NOT NULL,
        full_name VARCHAR(255) NOT NULL,
        role VARCHAR(50) NOT NULL CHECK(role IN ('sales', 'admin')),
        avatar_color VARCHAR(50) DEFAULT '#6366f1',
        otp_code VARCHAR(6),
        otp_expires_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- RBAC v2: department/category hierarchy. Departments/categories are
      -- ordinary user-manageable rows (created via the UI at runtime by
      -- super_admin/dept_admin respectively), not a fixed enum — every
      -- permission check below reads these tables, never a hardcoded list.
      CREATE TABLE IF NOT EXISTS departments (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        slug VARCHAR(100) UNIQUE NOT NULL,
        is_active BOOLEAN DEFAULT TRUE,
        created_by INTEGER REFERENCES users(id),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Labeled "services" in the API/UI to match business terminology;
      -- "categories" is the internal/DB name.
      CREATE TABLE IF NOT EXISTS categories (
        id SERIAL PRIMARY KEY,
        department_id INTEGER NOT NULL REFERENCES departments(id),
        name VARCHAR(255) NOT NULL,
        slug VARCHAR(100) NOT NULL,
        is_active BOOLEAN DEFAULT TRUE,
        created_by INTEGER REFERENCES users(id),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(department_id, slug)
      );

      CREATE TABLE IF NOT EXISTS renewals (
        id SERIAL PRIMARY KEY,
        unique_id VARCHAR(255) UNIQUE NOT NULL,
        client_name VARCHAR(255) NOT NULL,
        service VARCHAR(255) NOT NULL,
        renewal_date DATE,
        value NUMERIC NOT NULL DEFAULT 0,
        owner VARCHAR(255) NOT NULL,
        client_email VARCHAR(255) NOT NULL,
        sales_email VARCHAR(255),
        contact_number VARCHAR(50) DEFAULT '',
        reference_id VARCHAR(100) DEFAULT '',
        status VARCHAR(50) NOT NULL DEFAULT 'Active' CHECK(status IN ('Active', 'Pending Renewal', 'Renewed', 'Expired', '-')),
        locked INTEGER DEFAULT 1,
        follow_up_status VARCHAR(255) DEFAULT '',
        follow_up_remarks TEXT DEFAULT '',
        day_30_sent VARCHAR(10) DEFAULT 'No' CHECK(day_30_sent IN ('Yes', 'No')),
        day_20_sent VARCHAR(10) DEFAULT 'No' CHECK(day_20_sent IN ('Yes', 'No')),
        day_15_sent VARCHAR(10) DEFAULT 'No' CHECK(day_15_sent IN ('Yes', 'No')),
        day_10_sent VARCHAR(10) DEFAULT 'No' CHECK(day_10_sent IN ('Yes', 'No')),
        day_5_sent VARCHAR(10) DEFAULT 'No' CHECK(day_5_sent IN ('Yes', 'No')),
        day_3_sent VARCHAR(10) DEFAULT 'No' CHECK(day_3_sent IN ('Yes', 'No')),
        day_0_sent VARCHAR(10) DEFAULT 'No' CHECK(day_0_sent IN ('Yes', 'No')),
        sales_15_sent VARCHAR(10) DEFAULT 'No' CHECK(sales_15_sent IN ('Yes', 'No')),
        sales_5_sent VARCHAR(10) DEFAULT 'No' CHECK(sales_5_sent IN ('Yes', 'No')),
        sales_3_sent VARCHAR(10) DEFAULT 'No' CHECK(sales_3_sent IN ('Yes', 'No')),
        renewal_confirmation VARCHAR(50) DEFAULT 'pending',
        edit_status VARCHAR(50) DEFAULT NULL,
        edit_reason TEXT DEFAULT NULL,
        expiry_reason TEXT DEFAULT NULL,
        invoice_status VARCHAR(20) DEFAULT 'Not' CHECK(invoice_status IN ('Sent', 'Not')),
        invoice_number VARCHAR(100) DEFAULT NULL,
        invoice_value NUMERIC(15,2) DEFAULT NULL,
        invoice_sent_date DATE DEFAULT NULL,
        plan_period VARCHAR(50) DEFAULT 'yearly_plan' CHECK(plan_period IN ('monthly_plan', 'quarterly_plan', 'halfly_plan', 'yearly_plan')),
        plan_duration INTEGER DEFAULT 1,
        product VARCHAR(255) DEFAULT '',
        description TEXT DEFAULT '',
        quantity INTEGER DEFAULT 1,
        purchase_cost NUMERIC(15,2) DEFAULT 0,
        total_purchase_cost NUMERIC(15,2) DEFAULT 0,
        sales_cost NUMERIC(15,2) DEFAULT 0,
        total_sales_cost NUMERIC(15,2) DEFAULT 0,
        profit NUMERIC(15,2) DEFAULT 0,
        vendor VARCHAR(255) DEFAULT '',
        entity VARCHAR(255) DEFAULT '',
        created_by INTEGER REFERENCES users(id),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS renewal_history (
        id SERIAL PRIMARY KEY,
        renewal_id INTEGER NOT NULL REFERENCES renewals(id) ON DELETE CASCADE,
        action VARCHAR(255) NOT NULL,
        previous_data TEXT,
        new_data TEXT,
        performed_by INTEGER REFERENCES users(id),
        performed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS activity_logs (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id),
        action VARCHAR(255) NOT NULL,
        entity_type VARCHAR(255),
        entity_id VARCHAR(255),
        details TEXT,
        ip_address VARCHAR(255),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS email_logs (
        id SERIAL PRIMARY KEY,
        renewal_id INTEGER REFERENCES renewals(id) ON DELETE CASCADE,
        recipient_email VARCHAR(255) NOT NULL,
        recipient_type VARCHAR(50) NOT NULL CHECK(recipient_type IN ('client', 'sales', 'admin')),
        email_type VARCHAR(255) NOT NULL,
        subject VARCHAR(255) NOT NULL,
        status VARCHAR(50) DEFAULT 'sent' CHECK(status IN ('sent', 'failed', 'queued')),
        error_message TEXT,
        sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS notifications (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id),
        role VARCHAR(50),
        title VARCHAR(255) NOT NULL,
        message TEXT NOT NULL,
        type VARCHAR(50) DEFAULT 'info' CHECK(type IN ('info', 'warning', 'success', 'error')),
        read INTEGER DEFAULT 0,
        link VARCHAR(255),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS refresh_tokens (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash VARCHAR(512) UNIQUE NOT NULL,
        expires_at TIMESTAMP NOT NULL,
        revoked INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS trash_renewals (
        id SERIAL PRIMARY KEY,
        original_id INTEGER NOT NULL,
        unique_id VARCHAR(255),
        client_name VARCHAR(255),
        service VARCHAR(255),
        renewal_date DATE,
        value NUMERIC,
        owner VARCHAR(255),
        client_email VARCHAR(255),
        sales_email VARCHAR(255),
        status VARCHAR(255),
        locked INTEGER DEFAULT 0,
        follow_up_status VARCHAR(255),
        follow_up_remarks TEXT,
        day_30_sent VARCHAR(50),
        day_20_sent VARCHAR(50),
        day_15_sent VARCHAR(50),
        day_10_sent VARCHAR(50),
        day_5_sent VARCHAR(50),
        day_3_sent VARCHAR(50),
        day_0_sent VARCHAR(50) DEFAULT 'No',
        sales_15_sent VARCHAR(50),
        sales_5_sent VARCHAR(50),
        created_by INTEGER,
        created_at TIMESTAMP,
        updated_at TIMESTAMP,
        edit_status VARCHAR(255),
        edit_reason TEXT,
        expiry_reason TEXT,
        sales_3_sent VARCHAR(50),
        renewal_confirmation VARCHAR(50),
        contact_number VARCHAR(50),
        reference_id VARCHAR(255),
        invoice_status VARCHAR(20) DEFAULT 'Not',
        invoice_number VARCHAR(100) DEFAULT NULL,
        invoice_value NUMERIC(15,2) DEFAULT NULL,
        invoice_sent_date DATE DEFAULT NULL,
        plan_period VARCHAR(50) DEFAULT 'yearly_plan',
        plan_duration INTEGER DEFAULT 1,
        deleted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Ensure all required columns exist in the renewals table (in case it was created previously)
    await client.query(`
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS renewal_confirmation VARCHAR(50) DEFAULT 'pending';
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS edit_status VARCHAR(50) DEFAULT NULL;
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS edit_reason TEXT DEFAULT NULL;
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS expiry_reason TEXT DEFAULT NULL;
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN DEFAULT FALSE;
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS invoice_status VARCHAR(20) DEFAULT 'Not';
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS plan_period VARCHAR(50) DEFAULT 'yearly_plan';
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS invoice_number VARCHAR(100) DEFAULT NULL;
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS invoice_value NUMERIC(15,2) DEFAULT NULL;
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS invoice_sent_date DATE DEFAULT NULL;
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS payment_status VARCHAR(20) DEFAULT 'No';
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS payment_amount NUMERIC(15,2) DEFAULT NULL;
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS payment_received_date DATE DEFAULT NULL;
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS client_latitude NUMERIC(10, 8);
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS client_longitude NUMERIC(11, 8);
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS day_0_sent VARCHAR(10) DEFAULT 'No' CHECK(day_0_sent IN ('Yes', 'No'));
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS sales_3_sent VARCHAR(10) DEFAULT 'No' CHECK(sales_3_sent IN ('Yes', 'No'));
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS plan_duration INTEGER DEFAULT 1;
      
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS product VARCHAR(255) DEFAULT '';
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '';
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS quantity INTEGER DEFAULT 1;
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS purchase_cost NUMERIC(15,2) DEFAULT 0;
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS total_purchase_cost NUMERIC(15,2) DEFAULT 0;
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS sales_cost NUMERIC(15,2) DEFAULT 0;
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS total_sales_cost NUMERIC(15,2) DEFAULT 0;
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS profit NUMERIC(15,2) DEFAULT 0;
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS vendor VARCHAR(255) DEFAULT '';
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS entity VARCHAR(255) DEFAULT '';
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS invoice_type VARCHAR(50) DEFAULT 'Invoice';
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS quotation_number VARCHAR(255) DEFAULT '';
      -- Pre-existing bug found during testing: PATCH /:id/stop-email and its
      -- batch variant (server/routes/renewals.js) always wrote to this
      -- column, and the frontend's "stop/resume reminders" toggle
      -- (ClientDetails.jsx, RenewalsList.jsx) has been calling that route
      -- since it was built — but the column was never created, so every
      -- click threw a 500 in every environment, including production.
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS stop_email BOOLEAN DEFAULT FALSE;

      ALTER TABLE renewals DROP CONSTRAINT IF EXISTS renewals_renewal_confirmation_check;
      ALTER TABLE trash_renewals DROP CONSTRAINT IF EXISTS trash_renewals_renewal_confirmation_check;

      UPDATE renewals SET renewal_confirmation = 'quote_sent' WHERE renewal_confirmation = 'quotation_confirmation';
      UPDATE renewals SET renewal_confirmation = 'reminder_sent' WHERE renewal_confirmation = 'awaiting_with_vendor';
      UPDATE renewals SET renewal_confirmation = 'cancelled' WHERE renewal_confirmation = 'service_discontinued';

      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS payment_state VARCHAR(50) DEFAULT 'unknown';
      -- Read by safetyGate.checkLadderCollision, which referenced this column
      -- before it existed anywhere in the schema (always passed as a result).
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS last_reminder_sent_date DATE;
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS payment_state VARCHAR(50) DEFAULT 'unknown';

      CREATE TABLE IF NOT EXISTS agent_jobs (
        id SERIAL PRIMARY KEY,
        job_type VARCHAR(100) NOT NULL,
        user_id INTEGER REFERENCES users(id),
        status VARCHAR(50) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'running', 'completed', 'failed', 'cancelled')),
        payload JSONB DEFAULT '{}',
        result JSONB DEFAULT '{}',
        error TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        started_at TIMESTAMP,
        completed_at TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS agent_episodes (
        id SERIAL PRIMARY KEY,
        renewal_id INTEGER REFERENCES renewals(id) ON DELETE SET NULL,
        user_id INTEGER REFERENCES users(id),
        action VARCHAR(255) NOT NULL,
        context_snapshot JSONB DEFAULT '{}',
        retrieved_memory JSONB DEFAULT '[]',
        proposed_action JSONB DEFAULT '{}',
        model_version VARCHAR(100),
        confidence NUMERIC(5,4),
        human_verdict VARCHAR(50) DEFAULT 'pending' CHECK(human_verdict IN ('approved', 'edited', 'rejected', 'expired', 'pending')),
        edit_diff JSONB DEFAULT '{}',
        rejection_reason TEXT,
        approver_id INTEGER REFERENCES users(id),
        delayed_outcome VARCHAR(50) DEFAULT 'pending' CHECK(delayed_outcome IN ('replied', 'ignored', 'renewed', 'churned', 'complained', 'pending')),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Send idempotency: hash(renewal_id, action, date) must be unique so a
      -- retry, a redeploy re-running the daily sweep, or (once a send path
      -- exists) a second replica can never double-fire the same action twice
      -- in one day. A DB constraint, not application logic, per design.
      ALTER TABLE agent_episodes ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(64);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_agent_episodes_idempotency ON agent_episodes(idempotency_key) WHERE idempotency_key IS NOT NULL;

      CREATE TABLE IF NOT EXISTS agent_lessons (
        id SERIAL PRIMARY KEY,
        scope VARCHAR(50) NOT NULL CHECK(scope IN ('template', 'client', 'segment', 'global')),
        scope_key VARCHAR(255) NOT NULL,
        trigger_condition JSONB NOT NULL DEFAULT '{}',
        lesson TEXT NOT NULL,
        evidence_episode_ids JSONB DEFAULT '[]',
        proposed_rule_type VARCHAR(50) CHECK(proposed_rule_type IN ('prompt_hint', 'suppression', 'weight_adjust', 'validator')),
        confidence NUMERIC(5,4) DEFAULT 0.50,
        status VARCHAR(50) NOT NULL DEFAULT 'proposed' CHECK(status IN ('proposed', 'active', 'probation', 'retired')),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      -- Backfill payment_state based on payment_amount and invoice_value where derivable
      UPDATE renewals SET payment_state = 'paid' WHERE payment_status = 'Yes' OR (payment_amount IS NOT NULL AND invoice_value IS NOT NULL AND payment_amount >= invoice_value AND invoice_value > 0);
      UPDATE renewals SET payment_state = 'partially_paid' WHERE payment_amount IS NOT NULL AND invoice_value IS NOT NULL AND payment_amount > 0 AND payment_amount < invoice_value;
      UPDATE renewals SET payment_state = 'unpaid' WHERE (payment_status = 'No' OR payment_amount = 0) AND invoice_status = 'Sent' AND payment_state = 'unknown';

      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS invoice_status VARCHAR(20) DEFAULT 'Not';
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS plan_period VARCHAR(50) DEFAULT 'yearly_plan';
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS invoice_number VARCHAR(100) DEFAULT NULL;
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS invoice_value NUMERIC(15,2) DEFAULT NULL;
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS invoice_sent_date DATE DEFAULT NULL;
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS expiry_reason TEXT DEFAULT NULL;
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS payment_status VARCHAR(20) DEFAULT 'No';
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS payment_amount NUMERIC(15,2) DEFAULT NULL;
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS payment_received_date DATE DEFAULT NULL;
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS client_latitude NUMERIC(10, 8);
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS client_longitude NUMERIC(11, 8);
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS day_0_sent VARCHAR(50) DEFAULT 'No';
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS plan_duration INTEGER DEFAULT 1;
      
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS product VARCHAR(255) DEFAULT '';
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '';
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS quantity INTEGER DEFAULT 1;
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS purchase_cost NUMERIC(15,2) DEFAULT 0;
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS total_purchase_cost NUMERIC(15,2) DEFAULT 0;
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS sales_cost NUMERIC(15,2) DEFAULT 0;
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS total_sales_cost NUMERIC(15,2) DEFAULT 0;
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS profit NUMERIC(15,2) DEFAULT 0;
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS vendor VARCHAR(255) DEFAULT '';
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS entity VARCHAR(255) DEFAULT '';
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS quotation_number VARCHAR(255) DEFAULT '';
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS invoice_type VARCHAR(50) DEFAULT 'Invoice';
    `);

    // Create GPS tracking tables
    await client.query(`
      CREATE TABLE IF NOT EXISTS visits (
        id SERIAL PRIMARY KEY,
        renewal_id INTEGER NOT NULL REFERENCES renewals(id) ON DELETE CASCADE,
        cst_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        status VARCHAR(50) NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'checked_in', 'completed', 'cancelled')),
        start_time TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        arrival_time TIMESTAMP,
        check_in_time TIMESTAMP,
        check_out_time TIMESTAMP,
        start_latitude NUMERIC(10, 8) NOT NULL,
        start_longitude NUMERIC(11, 8) NOT NULL,
        client_reached BOOLEAN DEFAULT FALSE,
        arrival_latitude NUMERIC(10, 8),
        arrival_longitude NUMERIC(11, 8),
        arrival_distance_meters NUMERIC(10, 2),
        notes TEXT,
        photo_data TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS visit_locations (
        id SERIAL PRIMARY KEY,
        visit_id INTEGER NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
        latitude NUMERIC(10, 8) NOT NULL,
        longitude NUMERIC(11, 8) NOT NULL,
        accuracy NUMERIC(6, 2),
        captured_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_visits_cst_status ON visits(cst_id, status);
      CREATE INDEX IF NOT EXISTS idx_visits_renewal ON visits(renewal_id);
      CREATE INDEX IF NOT EXISTS idx_visit_locations_visit ON visit_locations(visit_id, captured_at DESC);

      CREATE TABLE IF NOT EXISTS user_login_logs (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        action VARCHAR(50) NOT NULL,
        ip_address VARCHAR(100),
        city VARCHAR(100),
        region VARCHAR(100),
        country VARCHAR(100),
        latitude NUMERIC(10, 8),
        longitude NUMERIC(11, 8),
        isp VARCHAR(255),
        user_agent TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE user_login_logs ADD COLUMN IF NOT EXISTS location_status TEXT;
      ALTER TABLE user_login_logs ADD COLUMN IF NOT EXISTS location_accuracy_m DOUBLE PRECISION;
      CREATE INDEX IF NOT EXISTS idx_user_login_logs_user ON user_login_logs(user_id, created_at DESC);

      -- PERF: renewals had zero indexes beyond the implicit primary key and
      -- the unique_id UNIQUE constraint, despite being the largest, most
      -- heavily-queried table in the app — every list/dashboard/agent query
      -- filtering on these columns was a full sequential scan. Cheap at the
      -- current demo-data row count (invisible), but sequential-scan cost
      -- grows linearly with table size and these are the exact columns hit
      -- on nearly every request (is_deleted+status: the list/dashboard/agent
      -- filter on almost every query; renewal_date: sort key + expiring-soon
      -- range filter; owner/sales_email: the 'sales' role row-scoping now
      -- applied on ~15 renewals.js routes, always via LOWER(...) comparisons,
      -- hence the functional indexes rather than plain ones; renewal_confirmation:
      -- the scheduler's bulk transition WHERE clause, run every 15 min against
      -- the whole table; vendor: the agent's vendor-breakdown tool).
      CREATE INDEX IF NOT EXISTS idx_renewals_active_lookup ON renewals(is_deleted, status, renewal_date);
      CREATE INDEX IF NOT EXISTS idx_renewals_renewal_confirmation ON renewals(renewal_confirmation);
      CREATE INDEX IF NOT EXISTS idx_renewals_owner_lower ON renewals(LOWER(owner));
      CREATE INDEX IF NOT EXISTS idx_renewals_sales_email_lower ON renewals(LOWER(sales_email));
      CREATE INDEX IF NOT EXISTS idx_renewals_vendor ON renewals(vendor);
    `);

    // Update existing renewals with dummy coordinates if not set (around Chennai/Bangalore)
    await client.query(`
      UPDATE renewals
      SET client_latitude = 12.9716, client_longitude = 77.5946
      WHERE client_latitude IS NULL OR client_longitude IS NULL;
    `);

    // Auto-update statuses based on renewal dates on startup
    await client.query(`
      UPDATE renewals 
      SET status = CASE 
        WHEN renewal_date - CURRENT_DATE < 0 THEN 'Expired'::varchar
        WHEN renewal_date - CURRENT_DATE <= 30 THEN 'Pending Renewal'::varchar
        ELSE 'Active'::varchar
      END
      WHERE status IN ('Active', 'Pending Renewal', 'Expired');

      UPDATE renewals
      SET renewal_confirmation = 'renewed'
      WHERE renewal_date IS NOT NULL 
        AND (renewal_date - CURRENT_DATE) > 30
        AND renewal_confirmation NOT IN ('renewed', 'lost', 'cancelled');   -- a person's lost/cancelled decision is never overwritten

      UPDATE renewals
      SET renewal_confirmation = 'pending'
      WHERE renewal_date IS NOT NULL 
        AND (renewal_date - CURRENT_DATE) < 30
        AND renewal_confirmation = 'renewed';
    `);

    // Add is_active column if it doesn't exist (migration)
    await client.query(`
      ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE;
    `);

    // Migrate existing finance users and constraints
    await client.query(`
      UPDATE users SET role = 'sales' WHERE role = 'finance';
      ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
      ALTER TABLE users ADD CONSTRAINT users_role_check CHECK(role IN ('sales', 'admin', 'super_admin', 'dept_admin', 'user', 'ceo', 'infra_manager'));

      UPDATE email_logs SET recipient_type = 'sales' WHERE recipient_type = 'finance';
      ALTER TABLE email_logs DROP CONSTRAINT IF EXISTS email_logs_recipient_type_check;
      ALTER TABLE email_logs ADD CONSTRAINT email_logs_recipient_type_check CHECK(recipient_type IN ('client', 'sales', 'admin'));

      UPDATE notifications SET role = 'sales' WHERE role = 'finance';
    `);

    // ============================================================
    // RBAC v2: super_admin / dept_admin / user, scoped by department/category.
    // Additive + staged, matching this file's existing convention (no
    // migration framework — initDb() IS the migration runner, idempotent on
    // every boot). Order matters: columns before data, data before the
    // constraint tightening (the constraint would reject old role values
    // otherwise).
    //
    // Rollback, if ever needed: this is intentionally NOT automated (no
    // down-migration tooling exists elsewhere in this file either) — the
    // two commands to reverse the constraint step are:
    //   ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
    //   ALTER TABLE users ADD CONSTRAINT users_role_check CHECK(role IN ('sales','admin'));
    // then re-run: UPDATE users SET role='admin' WHERE role IN ('super_admin','dept_admin');
    //              UPDATE users SET role='sales' WHERE role='user';
    // ============================================================

    // Widen the constraint to accept BOTH old and new role values before any
    // data migrates — the role UPDATEs below flip rows straight from
    // 'admin'/'sales' to 'super_admin'/'dept_admin'/'user', and Postgres
    // validates every row against a CHECK the instant it's added, so the
    // still-old-only constraint from the block above would reject them.
    // Tightened to new-values-only at the very end, once every row holds a
    // valid new-model role.
    await client.query(`
      ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
      ALTER TABLE users ADD CONSTRAINT users_role_check
        CHECK(role IN ('sales', 'admin', 'super_admin', 'dept_admin', 'user', 'ceo', 'infra_manager'));
    `);

    await client.query(`
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS department_id INTEGER REFERENCES departments(id);
      ALTER TABLE renewals ADD COLUMN IF NOT EXISTS category_id INTEGER REFERENCES categories(id);
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS department_id INTEGER;
      ALTER TABLE trash_renewals ADD COLUMN IF NOT EXISTS category_id INTEGER;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS department_id INTEGER REFERENCES departments(id);
      ALTER TABLE users ADD COLUMN IF NOT EXISTS category_id INTEGER REFERENCES categories(id);

      CREATE INDEX IF NOT EXISTS idx_renewals_department ON renewals(department_id);
      CREATE INDEX IF NOT EXISTS idx_renewals_category ON renewals(category_id);
      CREATE INDEX IF NOT EXISTS idx_users_department ON users(department_id);
      CREATE INDEX IF NOT EXISTS idx_users_category ON users(category_id);

      -- M0 Security Hardening (D-03, D-06)
      ALTER TABLE users ADD COLUMN IF NOT EXISTS invitation_token_hash VARCHAR(64);
      ALTER TABLE users ADD COLUMN IF NOT EXISTS invitation_expires_at TIMESTAMPTZ;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_attempts INT DEFAULT 0;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS last_failed_login_at TIMESTAMPTZ;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN DEFAULT FALSE;
      CREATE INDEX IF NOT EXISTS idx_users_invitation_token_hash ON users(invitation_token_hash) WHERE invitation_token_hash IS NOT NULL;

      -- M1 Foundations (D-18 Scheduler Advisory Locks & Duplicate Suppression)
      CREATE TABLE IF NOT EXISTS job_runs (
        id SERIAL PRIMARY KEY,
        job_name VARCHAR(100) NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'running',
        started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        finished_at TIMESTAMP,
        error TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_job_runs_name_started ON job_runs(job_name, started_at DESC);

      CREATE TABLE IF NOT EXISTS reminder_dispatch_log (
        id SERIAL PRIMARY KEY,
        renewal_id INTEGER NOT NULL REFERENCES renewals(id) ON DELETE CASCADE,
        cycle_key VARCHAR(50) NOT NULL,
        step_id VARCHAR(50) NOT NULL,
        channel VARCHAR(50) NOT NULL,
        dispatched_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (renewal_id, cycle_key, step_id, channel)
      );
      CREATE INDEX IF NOT EXISTS idx_reminder_dispatch_renewal_cycle ON reminder_dispatch_log(renewal_id, cycle_key);
    `);

    // Starter departments are no longer auto-seeded on every boot (they would
    // reappear after being deleted). Opt in with SEED_DEFAULT_DEPARTMENTS=true.
    if (process.env.SEED_DEFAULT_DEPARTMENTS === 'true') await client.query(`
      INSERT INTO departments (name, slug) VALUES
        ('Software Renewals', 'software-renewals'),
        ('Hardware Renewals', 'hardware-renewals')
      ON CONFLICT (tenant_id, slug) DO NOTHING;

      INSERT INTO categories (department_id, name, slug)
      SELECT d.id, c.name, c.slug FROM departments d
      CROSS JOIN (VALUES ('AWS', 'aws'), ('Microsoft', 'microsoft')) AS c(name, slug)
      WHERE d.slug = 'software-renewals'
      ON CONFLICT (department_id, slug) DO NOTHING;

      INSERT INTO categories (department_id, name, slug)
      SELECT d.id, c.name, c.slug FROM departments d
      CROSS JOIN (VALUES ('Servers', 'servers'), ('Networking', 'networking')) AS c(name, slug)
      WHERE d.slug = 'hardware-renewals'
      ON CONFLICT (department_id, slug) DO NOTHING;
    `);

    // Migrate existing role values. Both steps are self-limiting (they only
    // match the OLD role strings), so once migrated they're no-ops on every
    // later boot even though this file re-runs unconditionally.
    await client.query(`
      -- Promote the earliest-created 'admin' to 'super_admin' — only if no
      -- super_admin exists yet, so this never re-fires or promotes a second
      -- one. The system needs at least one super_admin to be able to create
      -- departments at all; any OTHER existing 'admin' rows become
      -- dept_admin below instead of also becoming super_admin.
      UPDATE users SET role = 'super_admin'
      WHERE id = (SELECT id FROM users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 1)
        AND NOT EXISTS (SELECT 1 FROM users WHERE role = 'super_admin');
    `);

    const { rows: userColRows } = await client.query(`
      SELECT 1 FROM information_schema.columns 
      WHERE table_schema = 'marslab_schema' AND table_name = 'users' AND column_name = 'tenant_id'
    `);
    const hasTenantIdCol = userColRows.length > 0;

    if (hasTenantIdCol) {
      await client.query(`
        -- Any remaining 'admin' rows default into dept_admin of Software —
        -- a starting point, reassignable via the Departments UI.
        UPDATE users SET role = 'dept_admin', department_id = (SELECT id FROM departments WHERE slug = 'software-renewals' AND tenant_id = users.tenant_id ORDER BY id ASC LIMIT 1)
        WHERE role = 'admin';

        WITH software_categories AS (
          SELECT id, department_id, ROW_NUMBER() OVER (ORDER BY id) as rn
          FROM categories
        ),
        sales_users AS (
          SELECT id, tenant_id, ROW_NUMBER() OVER (ORDER BY created_at) as rn
          FROM users WHERE role = 'sales'
        )
        UPDATE users u
        SET role = 'user',
            department_id = d.id,
            category_id = sc.id
        FROM sales_users su
        LEFT JOIN departments d ON d.tenant_id = su.tenant_id AND d.slug = 'software-renewals'
        LEFT JOIN software_categories sc ON sc.department_id = d.id AND sc.rn = ((su.rn - 1) % GREATEST((SELECT COUNT(*) FROM software_categories WHERE department_id = d.id), 1)) + 1
        WHERE u.id = su.id AND u.role = 'sales';
      `);
    } else {
      await client.query(`
        UPDATE users SET role = 'dept_admin', department_id = (SELECT id FROM departments WHERE slug = 'software-renewals' ORDER BY id ASC LIMIT 1)
        WHERE role = 'admin';

        WITH software_categories AS (
          SELECT id, ROW_NUMBER() OVER (ORDER BY id) as rn
          FROM categories
          WHERE department_id = (SELECT id FROM departments WHERE slug = 'software-renewals' ORDER BY id ASC LIMIT 1)
        ),
        sales_users AS (
          SELECT id, ROW_NUMBER() OVER (ORDER BY created_at) as rn
          FROM users WHERE role = 'sales'
        )
        UPDATE users u
        SET role = 'user',
            department_id = (SELECT id FROM departments WHERE slug = 'software-renewals' ORDER BY id ASC LIMIT 1),
            category_id = sc.id
        FROM sales_users su
        JOIN software_categories sc ON sc.rn = ((su.rn - 1) % GREATEST((SELECT COUNT(*) FROM software_categories), 1)) + 1
        WHERE u.id = su.id AND u.role = 'sales';
      `);
    }

    // Ensure all remaining legacy roles are migrated even if categories/departments were empty
    await client.query(`
      UPDATE users SET role = 'dept_admin' WHERE role = 'admin';
      UPDATE users SET role = 'user' WHERE role = 'sales';
    `);

    // Only now, after every row has a valid new-model role, tighten the
    // constraint — done last on purpose (see comment above).
    await client.query(`
      ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
      ALTER TABLE users ADD CONSTRAINT users_role_check CHECK(role IN ('super_admin', 'dept_admin', 'user', 'ceo', 'infra_manager'));
    `);

    // Base tables required by tenant isolation and later quotation migrations.
    await client.query(`
      CREATE TABLE IF NOT EXISTS automation_settings (
        key VARCHAR(255) PRIMARY KEY,
        value VARCHAR(255) NOT NULL,
        updated_by INTEGER REFERENCES users(id),
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS automation_logs (
        id SERIAL PRIMARY KEY,
        action VARCHAR(50) NOT NULL,
        note TEXT,
        performed_by INTEGER REFERENCES users(id),
        performed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS product_pricing (
        id SERIAL PRIMARY KEY,
        vendor VARCHAR(255) NOT NULL,
        product_name VARCHAR(255) NOT NULL,
        service_category VARCHAR(255) DEFAULT 'Software & Services',
        list_price NUMERIC(15,2) DEFAULT 0,
        erp_price NUMERIC(15,2) DEFAULT 0,
        purchase_cost NUMERIC(15,2) DEFAULT 0,
        sales_cost NUMERIC(15,2) DEFAULT 0,
        coupon_discount_percent NUMERIC(5,2) DEFAULT 0,
        description TEXT DEFAULT '',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      ALTER TABLE product_pricing ADD COLUMN IF NOT EXISTS purchase_cost NUMERIC(15,2) DEFAULT 0;

      CREATE TABLE IF NOT EXISTS quotations (
        id SERIAL PRIMARY KEY,
        quotation_number VARCHAR(100) UNIQUE NOT NULL,
        client_name VARCHAR(255) NOT NULL,
        client_email VARCHAR(255) NOT NULL,
        sales_email VARCHAR(255),
        created_by INTEGER REFERENCES users(id),
        items JSONB NOT NULL DEFAULT '[]',
        subtotal NUMERIC(15,2) NOT NULL DEFAULT 0,
        tax_percent NUMERIC(5,2) DEFAULT 18.00,
        tax_amount NUMERIC(15,2) NOT NULL DEFAULT 0,
        grand_total NUMERIC(15,2) NOT NULL DEFAULT 0,
        valid_until DATE,
        status VARCHAR(50) DEFAULT 'sent' CHECK(status IN ('draft', 'sent', 'agreed', 'disagreed', 'expired', 'superseded')),
        client_feedback TEXT,
        responded_at TIMESTAMP,
        response_token VARCHAR(255) UNIQUE,
        ai_pitch TEXT,
        ai_pricing_strategy TEXT,
        version INTEGER DEFAULT 1,
        parent_quote_id INTEGER REFERENCES quotations(id),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE quotations ADD COLUMN IF NOT EXISTS department_id INTEGER REFERENCES departments(id);
    `);

    // Some migrations grant access to the application role as they create tables.
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'rmt_app') THEN
          CREATE ROLE rmt_app LOGIN PASSWORD 'rmt_app_pass';
        END IF;
      END $$;
    `);

    // Apply migrations in order before seeding data or serving requests.
    const migrationsDir = path.join(__dirname, 'migrations');
    const migrationFiles = fs.readdirSync(migrationsDir)
      .filter(f => f.endsWith('.sql'))
      .sort();
    for (const file of migrationFiles) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      try {
        await client.query(sql);
      } catch (error) {
        throw new Error(`Database migration ${file} failed: ${error.message}`, { cause: error });
      }
    }
    await client.query(`
      GRANT USAGE ON SCHEMA marslab_schema TO rmt_app;
      GRANT ALL ON ALL TABLES IN SCHEMA marslab_schema TO rmt_app;
      GRANT ALL ON ALL SEQUENCES IN SCHEMA marslab_schema TO rmt_app;
      ALTER DEFAULT PRIVILEGES IN SCHEMA marslab_schema GRANT ALL ON TABLES TO rmt_app;
      ALTER DEFAULT PRIVILEGES IN SCHEMA marslab_schema GRANT ALL ON SEQUENCES TO rmt_app;
      GRANT rmt_app TO CURRENT_USER;
    `);
    console.log('✅ Milestone Schema Migrations & RLS policies configured successfully');

    // Seed CEO demo user only when SEED_DEMO_USERS is explicitly true and NOT in production (D-21)
    if (process.env.NODE_ENV !== 'production' && process.env.SEED_DEMO_USERS === 'true') {
      const { rows: ceoExists } = await client.query("SELECT 1 FROM users WHERE role = 'ceo' OR email = 'ceo.demo@marslab.work'");
      if (ceoExists.length === 0) {
        const ceoPassHash = await bcrypt.hash('admin123', 10);
        await client.query(`
          INSERT INTO users (username, email, password, full_name, role, avatar_color, is_active)
          VALUES ('ceo.demo', 'ceo.demo@marslab.work', $1, 'Executive Leadership', 'ceo', '#0ea5e9', TRUE)
          ON CONFLICT (tenant_id, email) DO NOTHING
        `, [ceoPassHash]);
      }
    }

    await client.query(`
      ALTER TABLE quotations ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES tenants(id);
      ALTER TABLE quotations ADD COLUMN IF NOT EXISTS is_new_client BOOLEAN DEFAULT FALSE;
      ALTER TABLE quotations ADD COLUMN IF NOT EXISTS contact_person VARCHAR(255) DEFAULT '';
      ALTER TABLE quotations ADD COLUMN IF NOT EXISTS contact_number VARCHAR(100) DEFAULT '';
      ALTER TABLE quotations ADD COLUMN IF NOT EXISTS client_gstin VARCHAR(50) DEFAULT '';
      ALTER TABLE quotations ADD COLUMN IF NOT EXISTS billing_address TEXT DEFAULT '';
      ALTER TABLE quotations ADD COLUMN IF NOT EXISTS invoice_number VARCHAR(100);
      ALTER TABLE quotations ADD COLUMN IF NOT EXISTS invoiced_at TIMESTAMP;
      ALTER TABLE quotations ADD COLUMN IF NOT EXISTS payment_status VARCHAR(50) DEFAULT 'unpaid';
      ALTER TABLE quotations ADD COLUMN IF NOT EXISTS amount_paid NUMERIC(15,2) DEFAULT 0;
      ALTER TABLE quotations ADD COLUMN IF NOT EXISTS payment_history JSONB DEFAULT '[]';
      ALTER TABLE quotations ADD COLUMN IF NOT EXISTS due_date DATE;
      ALTER TABLE quotations ADD COLUMN IF NOT EXISTS payment_terms VARCHAR(255) DEFAULT 'Net 15';
      ALTER TABLE quotations DROP CONSTRAINT IF EXISTS quotations_status_check;

      CREATE TABLE IF NOT EXISTS quotation_branding (
        id SERIAL PRIMARY KEY,
        tenant_id UUID REFERENCES tenants(id),
        company_name VARCHAR(255) DEFAULT 'Enterprise Solutions & Services',
        tagline TEXT DEFAULT '',
        address TEXT DEFAULT '',
        gstin VARCHAR(50) DEFAULT '',
        pan VARCHAR(50) DEFAULT '',
        cin VARCHAR(50) DEFAULT '',
        email VARCHAR(255) DEFAULT '',
        phone VARCHAR(50) DEFAULT '',
        website VARCHAR(255) DEFAULT '',
        logo_url TEXT DEFAULT '',
        default_tax_percent NUMERIC(5,2) DEFAULT 18.00,
        default_tax_type VARCHAR(50) DEFAULT 'IGST',
        bank_name VARCHAR(255) DEFAULT '',
        account_number VARCHAR(100) DEFAULT '',
        ifsc VARCHAR(50) DEFAULT '',
        branch VARCHAR(255) DEFAULT '',
        upi_id VARCHAR(100) DEFAULT '',
        signatory_name VARCHAR(255) DEFAULT '',
        signatory_title VARCHAR(255) DEFAULT '',
        msme_udyam VARCHAR(100) DEFAULT '',
        msme_type VARCHAR(100) DEFAULT '',
        include_msme BOOLEAN DEFAULT FALSE,
        include_banking BOOLEAN DEFAULT TRUE,
        registered_office TEXT DEFAULT '',
        signature_url TEXT DEFAULT '',
        upi_qr_url TEXT DEFAULT '',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );

      ALTER TABLE quotation_branding ADD COLUMN IF NOT EXISTS signature_url TEXT;
      ALTER TABLE quotation_branding ADD COLUMN IF NOT EXISTS upi_qr_url TEXT;
      ALTER TABLE email_logs ADD COLUMN IF NOT EXISTS message_body TEXT;
      CREATE INDEX IF NOT EXISTS idx_quotations_client ON quotations(LOWER(client_name));
      CREATE INDEX IF NOT EXISTS idx_quotations_status ON quotations(status);
      CREATE INDEX IF NOT EXISTS idx_quotations_invoice_num ON quotations(invoice_number);
      CREATE INDEX IF NOT EXISTS idx_quotations_payment_status ON quotations(payment_status);
      CREATE INDEX IF NOT EXISTS idx_quotations_token ON quotations(response_token);
      CREATE INDEX IF NOT EXISTS idx_quotations_dept ON quotations(department_id);
      CREATE INDEX IF NOT EXISTS idx_quotations_created_by ON quotations(created_by);
      CREATE INDEX IF NOT EXISTS idx_quotations_created_at ON quotations(created_at);

      CREATE TABLE IF NOT EXISTS assistant_learning_memory (
        id SERIAL PRIMARY KEY,
        tenant_id UUID,
        user_id INTEGER,
        normalized_query VARCHAR(500) NOT NULL,
        intent VARCHAR(80) NOT NULL,
        answer_preview TEXT,
        hit_count INTEGER DEFAULT 1,
        thumbs_up_count INTEGER DEFAULT 0,
        thumbs_down_count INTEGER DEFAULT 0,
        last_asked_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_assistant_tenant_query UNIQUE (tenant_id, normalized_query)
      );
      CREATE INDEX IF NOT EXISTS idx_assistant_learning_tenant ON assistant_learning_memory(tenant_id);
    `);

    // Seed default automation settings only if an active tenant exists
    const { rows: tenantCheckRows } = await client.query('SELECT id FROM tenants LIMIT 1');
    if (tenantCheckRows.length > 0) {
      await client.query(`
        INSERT INTO automation_settings (tenant_id, key, value)
        VALUES ($1, 'email_automation', 'start')
        ON CONFLICT (tenant_id, key) DO NOTHING
      `, [tenantCheckRows[0].id]);
    }

    // Seed product pricing catalog directly from client renewal records if empty or sync missing entries
    await client.query(`
      INSERT INTO product_pricing (tenant_id, vendor, product_name, service_category, list_price, erp_price, purchase_cost, sales_cost, coupon_discount_percent, description)
      SELECT 
        r.tenant_id,
        r.vendor,
        r.product AS product_name,
        COALESCE(NULLIF(r.service, ''), 'Software & Services') AS service_category,
        ROUND(COALESCE(NULLIF(AVG(r.sales_cost), 0), NULLIF(AVG(r.value), 0), 1000) * 1.15, 2) AS list_price,
        0.00 AS erp_price,
        ROUND(COALESCE(NULLIF(AVG(r.purchase_cost), 0), 0), 2) AS purchase_cost,
        ROUND(COALESCE(NULLIF(AVG(r.sales_cost), 0), NULLIF(AVG(r.value / NULLIF(r.quantity, 0)), 0), 0), 2) AS sales_cost,
        10.00 AS coupon_discount_percent,
        CONCAT('Synced from client renewals (Service Plan: ', COALESCE(r.service, 'General'), ')') AS description
      FROM renewals r
      WHERE r.vendor IS NOT NULL AND r.vendor != '' AND r.product IS NOT NULL AND r.product != ''
        AND NOT EXISTS (
          SELECT 1 FROM product_pricing p 
          WHERE p.tenant_id = r.tenant_id AND LOWER(p.vendor) = LOWER(r.vendor) AND LOWER(p.product_name) = LOWER(r.product)
        )
      GROUP BY r.tenant_id, r.vendor, r.product, r.service;

      UPDATE product_pricing p
      SET 
        purchase_cost = CASE WHEN sub.avg_purchase_cost > 0 THEN sub.avg_purchase_cost ELSE p.purchase_cost END,
        sales_cost = CASE WHEN sub.avg_sales_cost > 0 THEN sub.avg_sales_cost ELSE p.sales_cost END
      FROM (
        SELECT 
          LOWER(r.vendor) AS vendor_clean, 
          LOWER(r.product) AS product_clean, 
          ROUND(COALESCE(NULLIF(AVG(r.purchase_cost), 0), 0), 2) AS avg_purchase_cost,
          ROUND(COALESCE(NULLIF(AVG(r.sales_cost), 0), 0), 2) AS avg_sales_cost
        FROM renewals r
        WHERE r.vendor IS NOT NULL AND r.vendor != '' 
          AND r.product IS NOT NULL AND r.product != '' 
          AND (r.purchase_cost > 0 OR r.sales_cost > 0)
        GROUP BY LOWER(r.vendor), LOWER(r.product)
      ) sub
      WHERE LOWER(p.vendor) = sub.vendor_clean 
        AND LOWER(p.product_name) = sub.product_clean;
    `);
    console.log('✅ Product Pricing Catalog synced with default ERP price = 0.00.');

    // Synchronize PostgreSQL ID sequences to prevent duplicate key constraint violations
    await client.query(`
      SELECT setval(pg_get_serial_sequence('product_pricing', 'id'), COALESCE((SELECT MAX(id) FROM product_pricing), 0) + 1, false);
      SELECT setval(pg_get_serial_sequence('automation_logs', 'id'), COALESCE((SELECT MAX(id) FROM automation_logs), 0) + 1, false);
      SELECT setval(pg_get_serial_sequence('notifications', 'id'), COALESCE((SELECT MAX(id) FROM notifications), 0) + 1, false);
      SELECT setval(pg_get_serial_sequence('email_logs', 'id'), COALESCE((SELECT MAX(id) FROM email_logs), 0) + 1, false);
      SELECT setval(pg_get_serial_sequence('renewals', 'id'), COALESCE((SELECT MAX(id) FROM renewals), 0) + 1, false);
      SELECT setval(pg_get_serial_sequence('users', 'id'), COALESCE((SELECT MAX(id) FROM users), 0) + 1, false);
      SELECT setval(pg_get_serial_sequence('quotations', 'id'), COALESCE((SELECT MAX(id) FROM quotations), 0) + 1, false);
    `);

    // Fix email_logs recipient_type constraint to include 'admin' and 'finance'
    await client.query(`
      ALTER TABLE email_logs DROP CONSTRAINT IF EXISTS email_logs_recipient_type_check;
      ALTER TABLE email_logs ADD CONSTRAINT email_logs_recipient_type_check
        CHECK(recipient_type IN ('client', 'sales', 'admin', 'finance'));
    `);

    // Preserve email logs even if a client renewal is deleted from system
    await client.query(`
      ALTER TABLE email_logs ADD COLUMN IF NOT EXISTS client_name VARCHAR(255);
      ALTER TABLE email_logs ADD COLUMN IF NOT EXISTS service VARCHAR(255);
      -- who sent a mailbox email, so each person's "Sent" folder shows only their own
      ALTER TABLE email_logs ADD COLUMN IF NOT EXISTS sent_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
      
      ALTER TABLE email_logs DROP CONSTRAINT IF EXISTS email_logs_renewal_id_fkey;
      ALTER TABLE email_logs ADD CONSTRAINT email_logs_renewal_id_fkey 
        FOREIGN KEY (renewal_id) REFERENCES renewals(id) ON DELETE SET NULL;

      UPDATE email_logs el
      SET client_name = r.client_name,
          service = r.service
      FROM renewals r
      WHERE el.renewal_id = r.id AND (el.client_name IS NULL OR el.service IS NULL);
    `);

    // Create trigger to automatically reset sent flags on date changes (Insert or Update)
    await client.query(`
      CREATE OR REPLACE FUNCTION recalc_renewal_sent_flags()
      RETURNS TRIGGER AS $$
      BEGIN
        IF TG_OP = 'INSERT' OR NEW.renewal_date IS DISTINCT FROM OLD.renewal_date THEN
          IF NEW.renewal_date IS NOT NULL THEN
            NEW.day_30_sent   = 'No';
            NEW.day_20_sent   = 'No';
            NEW.day_15_sent   = 'No';
            NEW.day_10_sent   = 'No';
            NEW.day_5_sent    = 'No';
            NEW.day_3_sent    = 'No';
            NEW.day_0_sent    = 'No';
            NEW.sales_15_sent = 'No';
            NEW.sales_5_sent  = 'No';
            NEW.sales_3_sent  = 'No';
          END IF;
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;

      DROP TRIGGER IF EXISTS trigger_recalc_renewal_sent_flags ON renewals;
      CREATE TRIGGER trigger_recalc_renewal_sent_flags
      BEFORE INSERT OR UPDATE ON renewals
      FOR EACH ROW
      EXECUTE FUNCTION recalc_renewal_sent_flags();
    `);

    // Reset sent flags on startup for active/pending renewals that need email evaluation
    await client.query(`
      UPDATE renewals SET
        day_30_sent   = 'No',
        day_20_sent   = 'No',
        day_15_sent   = 'No',
        day_10_sent   = 'No',
        day_5_sent    = 'No',
        day_3_sent    = 'No',
        day_0_sent    = 'No',
        sales_15_sent = 'No',
        sales_5_sent  = 'No',
        sales_3_sent  = 'No'
      WHERE renewal_date IS NOT NULL AND status IN ('Active', 'Pending Renewal');
    `);

    // No auto-seeding. All users are created manually via User Management.
    // Users removed from the application are permanently deleted from the database.

    console.log('PostgreSQL database tables initialized');    // Check if client_tracking_schema.visits table exists before attaching triggers
    const { rows: ctsVisitsExists } = await client.query(`
      SELECT 1 FROM information_schema.tables 
      WHERE table_schema = 'client_tracking_schema' AND table_name = 'visits'
    `);

    if (ctsVisitsExists.length > 0) {
      // Create DB-level triggers to auto-sync visits and locations from client_tracking_schema to marslab_schema
      await client.query(`
        CREATE OR REPLACE FUNCTION client_tracking_schema.sync_visit_to_rms_trigger_fn()
        RETURNS TRIGGER AS $$
        DECLARE
            target_renewal_id INTEGER;
            target_cst_id INTEGER;
        BEGIN
            -- 1. Find corresponding rms_renewal_id
            SELECT rms_renewal_id INTO target_renewal_id 
            FROM client_tracking_schema.renewals 
            WHERE id = NEW.renewal_id;

            -- 2. Find corresponding rms_user_id
            SELECT rms_user_id INTO target_cst_id 
            FROM client_tracking_schema.users 
            WHERE id = NEW.cst_id;

            -- 3. If target_renewal_id or target_cst_id are NULL, try fallback matching
            IF target_renewal_id IS NULL THEN
                SELECT id INTO target_renewal_id 
                FROM marslab_schema.renewals 
                WHERE unique_id = (SELECT unique_id FROM client_tracking_schema.renewals WHERE id = NEW.renewal_id);
            END IF;

            IF target_cst_id IS NULL THEN
                SELECT id INTO target_cst_id 
                FROM marslab_schema.users 
                WHERE email = (SELECT email FROM client_tracking_schema.users WHERE id = NEW.cst_id);
            END IF;

            -- 4. If we still don't have IDs, we cannot sync
            IF target_renewal_id IS NULL OR target_cst_id IS NULL THEN
                RAISE WARNING 'Cannot sync visit %: target_renewal_id=%, target_cst_id=%', NEW.id, target_renewal_id, target_cst_id;
                RETURN NEW;
            END IF;

            -- 5. Insert or Update marslab_schema.visits
            INSERT INTO marslab_schema.visits (
                id, renewal_id, cst_id, status, start_time, arrival_time, check_in_time,
                check_out_time, start_latitude, start_longitude, client_reached,
                arrival_latitude, arrival_longitude, arrival_distance_meters, notes,
                photo_data, created_at, updated_at,
                distance_km, signature_data, checklist_data, voice_note_data,
                location_override, location_override_reason
            ) VALUES (
                NEW.id, target_renewal_id, target_cst_id, NEW.status, NEW.start_time, NEW.arrival_time, NEW.check_in_time,
                NEW.check_out_time, NEW.start_latitude, NEW.start_longitude, NEW.client_reached,
                NEW.arrival_latitude, NEW.arrival_longitude, NEW.arrival_distance_meters, NEW.notes,
                NEW.photo_data, NEW.created_at, NEW.updated_at,
                NEW.distance_km, NEW.signature_data, NEW.checklist_data, NEW.voice_note_data,
                NEW.location_override, NEW.location_override_reason
            )
            ON CONFLICT (id) DO UPDATE SET
                renewal_id = EXCLUDED.renewal_id,
                cst_id = EXCLUDED.cst_id,
                status = EXCLUDED.status,
                arrival_time = EXCLUDED.arrival_time,
                check_in_time = EXCLUDED.check_in_time,
                check_out_time = EXCLUDED.check_out_time,
                client_reached = EXCLUDED.client_reached,
                arrival_latitude = EXCLUDED.arrival_latitude,
                arrival_longitude = EXCLUDED.arrival_longitude,
                arrival_distance_meters = EXCLUDED.arrival_distance_meters,
                notes = EXCLUDED.notes,
                photo_data = EXCLUDED.photo_data,
                distance_km = EXCLUDED.distance_km,
                signature_data = EXCLUDED.signature_data,
                checklist_data = EXCLUDED.checklist_data,
                voice_note_data = EXCLUDED.voice_note_data,
                location_override = EXCLUDED.location_override,
                location_override_reason = EXCLUDED.location_override_reason,
                updated_at = EXCLUDED.updated_at;

            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;

        CREATE OR REPLACE FUNCTION client_tracking_schema.sync_visit_delete_to_rms_trigger_fn()
        RETURNS TRIGGER AS $$
        BEGIN
            DELETE FROM marslab_schema.visits WHERE id = OLD.id;
            RETURN OLD;
        END;
        $$ LANGUAGE plpgsql;

        CREATE OR REPLACE FUNCTION client_tracking_schema.sync_location_to_rms_trigger_fn()
        RETURNS TRIGGER AS $$
        BEGIN
            INSERT INTO marslab_schema.visit_locations (
                id, visit_id, latitude, longitude, accuracy, captured_at
            ) VALUES (
                NEW.id, NEW.visit_id, NEW.latitude, NEW.longitude, NEW.accuracy, NEW.captured_at
            )
            ON CONFLICT (id) DO UPDATE SET
                visit_id = EXCLUDED.visit_id,
                latitude = EXCLUDED.latitude,
                longitude = EXCLUDED.longitude,
                accuracy = EXCLUDED.accuracy,
                captured_at = EXCLUDED.captured_at;

            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;

        CREATE OR REPLACE FUNCTION client_tracking_schema.sync_location_delete_to_rms_trigger_fn()
        RETURNS TRIGGER AS $$
        BEGIN
            DELETE FROM marslab_schema.visit_locations WHERE id = OLD.id;
            RETURN OLD;
        END;
        $$ LANGUAGE plpgsql;

        -- Bind triggers
        DROP TRIGGER IF EXISTS trg_sync_visit_to_rms ON client_tracking_schema.visits;
        CREATE TRIGGER trg_sync_visit_to_rms
        AFTER INSERT OR UPDATE ON client_tracking_schema.visits
        FOR EACH ROW EXECUTE FUNCTION client_tracking_schema.sync_visit_to_rms_trigger_fn();

        DROP TRIGGER IF EXISTS trg_sync_visit_delete_to_rms ON client_tracking_schema.visits;
        CREATE TRIGGER trg_sync_visit_delete_to_rms
        AFTER DELETE ON client_tracking_schema.visits
        FOR EACH ROW EXECUTE FUNCTION client_tracking_schema.sync_visit_delete_to_rms_trigger_fn();

        DROP TRIGGER IF EXISTS trg_sync_location_to_rms ON client_tracking_schema.visit_locations;
        CREATE TRIGGER trg_sync_location_to_rms
        AFTER INSERT OR UPDATE ON client_tracking_schema.visit_locations
        FOR EACH ROW EXECUTE FUNCTION client_tracking_schema.sync_location_to_rms_trigger_fn();

        DROP TRIGGER IF EXISTS trg_sync_location_delete_to_rms ON client_tracking_schema.visit_locations;
        CREATE TRIGGER trg_sync_location_delete_to_rms
        AFTER DELETE ON client_tracking_schema.visit_locations
        FOR EACH ROW EXECUTE FUNCTION client_tracking_schema.sync_location_delete_to_rms_trigger_fn();
      `);
      console.log('✅ CTS-to-RMS Database Triggers configured successfully');
    }
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock(771427025)');
      client.release();
    } catch (error) {
      client.release(error);
    }
  }
};

export const checkDatabaseReady = () => pool.query({ text: 'SELECT 1', query_timeout: 2000 });

/**
 * Multi-Tenant Database Proxy (Section 3.2):
 * Wraps pg.Pool to automatically enforce PostgreSQL Row-Level Security (RLS)
 * within the active AsyncLocalStorage tenant context while allowing transparent
 * bypass during initialization, migrations, or platform-level queries.
 */
const dbWrapper = new Proxy(pool, {
  get(target, prop, receiver) {
    if (prop === 'query') {
      return async (text, params) => {
        const context = getTenantContext();
        const client = await pool.connect();
        try {
          if (context?.tenantId) {
            await client.query('SET ROLE rmt_app');
            await client.query(
              "SELECT set_config('app.tenant_id', $1, false), set_config('app.bypass_rls', $2, false)",
              [context.tenantId, context.bypassRls ? 'on' : 'off']
            );
          } else {
            await client.query("SELECT set_config('app.bypass_rls', 'on', false)");
          }
          return await client.query(text, params);
        } finally {
          try {
            await client.query("RESET ROLE; SELECT set_config('app.tenant_id', '', false), set_config('app.bypass_rls', '', false);");
          } catch (_) {}
          client.release();
        }
      };
    }

    if (prop === 'connect') {
      return async () => {
        const context = getTenantContext();
        const client = await pool.connect();
        try {
          if (context?.tenantId) {
            await client.query('SET ROLE rmt_app');
            await client.query(
              "SELECT set_config('app.tenant_id', $1, false), set_config('app.bypass_rls', $2, false)",
              [context.tenantId, context.bypassRls ? 'on' : 'off']
            );
          } else {
            await client.query("SELECT set_config('app.bypass_rls', 'on', false)");
          }
        } catch (err) {
          client.release();
          throw err;
        }

        const originalRelease = client.release.bind(client);
        let released = false;
        client.release = async (err) => {
          if (released) return;
          released = true;
          try {
            await client.query("RESET ROLE; SELECT set_config('app.tenant_id', '', false), set_config('app.bypass_rls', '', false);");
          } catch (_) {}
          return originalRelease(err);
        };
        return client;
      };
    }

    const value = Reflect.get(target, prop, receiver);
    if (typeof value === 'function') {
      return value.bind(target);
    }
    return value;
  },
});

export { pool };
export default dbWrapper;
