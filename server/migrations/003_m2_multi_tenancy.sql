-- Migration 003: Milestone M2 Multi-Tenancy
-- Tenants, per-tenant uniqueness, ID counters, tenant_id backfill, and Row-Level Security (RLS)

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Tenants Table
CREATE TABLE IF NOT EXISTS marslab_schema.tenants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug VARCHAR(100) UNIQUE NOT NULL,
  company_name VARCHAR(255) NOT NULL,
  legal_name VARCHAR(255),
  gstin VARCHAR(50),
  billing_address TEXT,
  state_code VARCHAR(10),
  country VARCHAR(50) DEFAULT 'India',
  timezone VARCHAR(50) DEFAULT 'Asia/Kolkata',
  currency VARCHAR(10) DEFAULT 'INR',
  fiscal_year_start_month INTEGER DEFAULT 4,
  id_prefix VARCHAR(20) DEFAULT 'RMT',
  deployment_mode VARCHAR(20) DEFAULT 'cloud' CHECK (deployment_mode IN ('cloud', 'private')),
  status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'trial', 'cancelled')),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_tenants_slug ON marslab_schema.tenants(slug);

-- 2. Default tenant seeding disabled (clean SaaS multi-tenant mode)
-- INSERT INTO marslab_schema.tenants (slug, company_name, legal_name, country, timezone, currency, id_prefix, status)
-- VALUES ('marslab', 'MarsLab Technologies', 'MarsLab Technologies Pvt Ltd', 'India', 'Asia/Kolkata', 'INR', 'RMT', 'active')
-- ON CONFLICT (slug) DO NOTHING;

-- 3. Tenant ID Counters Table
CREATE TABLE IF NOT EXISTS marslab_schema.tenant_counters (
  tenant_id UUID NOT NULL REFERENCES marslab_schema.tenants(id) ON DELETE CASCADE,
  counter_type VARCHAR(50) NOT NULL DEFAULT 'renewal',
  last_val BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, counter_type)
);

-- 4. Backfill tenant_id on all tenant-owned tables
DO $$
DECLARE
  marslab_id UUID;
  t RECORD;
BEGIN
  SELECT id INTO marslab_id FROM marslab_schema.tenants WHERE slug = 'marslab';
  IF marslab_id IS NULL THEN
    SELECT id INTO marslab_id FROM marslab_schema.tenants ORDER BY created_at ASC LIMIT 1;
  END IF;
  IF marslab_id IS NULL THEN
    INSERT INTO marslab_schema.tenants (slug, company_name, legal_name, country, timezone, currency, id_prefix, status)
    VALUES ('marslab', 'MarsLab Technologies', 'MarsLab Technologies Pvt Ltd', 'India', 'Asia/Kolkata', 'INR', 'RMT', 'active')
    ON CONFLICT (slug) DO UPDATE SET updated_at = CURRENT_TIMESTAMP
    RETURNING id INTO marslab_id;
  END IF;

  FOR t IN
    SELECT unnest(ARRAY[
      'users', 'departments', 'categories', 'renewals', 'trash_renewals',
      'renewal_history', 'activity_logs', 'email_logs', 'notifications',
      'refresh_tokens', 'user_login_logs', 'visits', 'visit_locations',
      'automation_settings', 'automation_logs', 'product_pricing',
      'quotations', 'job_runs', 'reminder_dispatch_log',
      'agent_episodes', 'agent_jobs', 'agent_lessons'
    ]) AS table_name
  LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'marslab_schema' AND table_name = t.table_name) THEN
      -- Add column
      EXECUTE format('ALTER TABLE marslab_schema.%I ADD COLUMN IF NOT EXISTS tenant_id UUID;', t.table_name);
      -- Backfill
      EXECUTE format('UPDATE marslab_schema.%I SET tenant_id = %L WHERE tenant_id IS NULL;', t.table_name, marslab_id);
      -- Enforce NOT NULL
      EXECUTE format('ALTER TABLE marslab_schema.%I ALTER COLUMN tenant_id SET NOT NULL;', t.table_name);
      -- Default to session app.tenant_id, falling back to MarsLab tenant ID
      EXECUTE format('ALTER TABLE marslab_schema.%I ALTER COLUMN tenant_id SET DEFAULT COALESCE(NULLIF(current_setting(''app.tenant_id'', true), '''')::UUID, %L::UUID);', t.table_name, marslab_id);
      -- Add FK if not exists
      IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints
        WHERE table_schema = 'marslab_schema' AND table_name = t.table_name AND constraint_name = 'fk_' || t.table_name || '_tenant'
      ) THEN
        EXECUTE format('ALTER TABLE marslab_schema.%I ADD CONSTRAINT fk_%s_tenant FOREIGN KEY (tenant_id) REFERENCES marslab_schema.tenants(id) ON DELETE CASCADE;', t.table_name, t.table_name);
      END IF;
      -- Create index
      EXECUTE format('CREATE INDEX IF NOT EXISTS idx_%s_tenant_id ON marslab_schema.%I(tenant_id);', t.table_name, t.table_name);
    END IF;
  END LOOP;
END $$;

-- 5. Per-Tenant Uniqueness
-- renewals: unique_id scoped to tenant
ALTER TABLE marslab_schema.renewals DROP CONSTRAINT IF EXISTS renewals_unique_id_key;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_schema = 'marslab_schema' AND table_name = 'renewals' AND constraint_name = 'renewals_tenant_unique_id'
  ) THEN
    ALTER TABLE marslab_schema.renewals ADD CONSTRAINT renewals_tenant_unique_id UNIQUE (tenant_id, unique_id);
  END IF;
END $$;

-- users: email and username scoped to tenant
ALTER TABLE marslab_schema.users DROP CONSTRAINT IF EXISTS users_email_key;
ALTER TABLE marslab_schema.users DROP CONSTRAINT IF EXISTS users_username_key;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_schema = 'marslab_schema' AND table_name = 'users' AND constraint_name = 'users_tenant_email_key'
  ) THEN
    ALTER TABLE marslab_schema.users ADD CONSTRAINT users_tenant_email_key UNIQUE (tenant_id, email);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_schema = 'marslab_schema' AND table_name = 'users' AND constraint_name = 'users_tenant_username_key'
  ) THEN
    ALTER TABLE marslab_schema.users ADD CONSTRAINT users_tenant_username_key UNIQUE (tenant_id, username);
  END IF;
END $$;

-- departments: slug scoped to tenant
ALTER TABLE marslab_schema.departments DROP CONSTRAINT IF EXISTS departments_slug_key;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_schema = 'marslab_schema' AND table_name = 'departments' AND constraint_name = 'departments_tenant_slug_key'
  ) THEN
    ALTER TABLE marslab_schema.departments ADD CONSTRAINT departments_tenant_slug_key UNIQUE (tenant_id, slug);
  END IF;
END $$;

-- automation_settings: composite primary key (tenant_id, key)
ALTER TABLE marslab_schema.automation_settings DROP CONSTRAINT IF EXISTS automation_settings_pkey;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_schema = 'marslab_schema' AND table_name = 'automation_settings' AND constraint_type = 'PRIMARY KEY'
  ) THEN
    ALTER TABLE marslab_schema.automation_settings ADD PRIMARY KEY (tenant_id, key);
  END IF;
END $$;

-- 6. Initialize tenant_counters for MarsLab
INSERT INTO marslab_schema.tenant_counters (tenant_id, counter_type, last_val, updated_at)
SELECT
  t.id,
  'renewal',
  COALESCE(MAX(CAST(NULLIF(regexp_replace(r.unique_id, '[^0-9]', '', 'g'), '') AS BIGINT)), 0),
  CURRENT_TIMESTAMP
FROM marslab_schema.tenants t
LEFT JOIN marslab_schema.renewals r ON r.tenant_id = t.id
WHERE t.slug = 'marslab'
GROUP BY t.id
ON CONFLICT (tenant_id, counter_type) DO UPDATE SET last_val = GREATEST(tenant_counters.last_val, EXCLUDED.last_val);

-- 7. Row Level Security (RLS) on all tenant-scoped tables
DO $$
DECLARE
  t RECORD;
BEGIN
  FOR t IN
    SELECT unnest(ARRAY[
      'renewals', 'users', 'departments', 'categories', 'trash_renewals',
      'renewal_history', 'activity_logs', 'email_logs', 'notifications',
      'refresh_tokens', 'visits', 'visit_locations', 'automation_settings',
      'automation_logs', 'product_pricing', 'quotations', 'job_runs',
      'reminder_dispatch_log'
    ]) AS table_name
  LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'marslab_schema' AND table_name = t.table_name) THEN
      EXECUTE format('ALTER TABLE marslab_schema.%I ENABLE ROW LEVEL SECURITY;', t.table_name);
      EXECUTE format('ALTER TABLE marslab_schema.%I FORCE ROW LEVEL SECURITY;', t.table_name);
      EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON marslab_schema.%I;', t.table_name);
      EXECUTE format(
        'CREATE POLICY tenant_isolation_policy ON marslab_schema.%I ' ||
        'FOR ALL USING (' ||
        '  current_setting(''app.bypass_rls'', true) = ''on'' ' ||
        '  OR tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid' ||
        ') WITH CHECK (' ||
        '  current_setting(''app.bypass_rls'', true) = ''on'' ' ||
        '  OR tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid' ||
        ');',
        t.table_name
      );
    END IF;
  END LOOP;
END $$;
