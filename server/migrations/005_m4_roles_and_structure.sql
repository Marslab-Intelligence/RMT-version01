-- ============================================================
-- Migration 005: Milestone M4 Roles, Structure & Scoping
-- Section 4 (Roles, Departments, Categories, Field Cost Visibility, Required Fields)
-- ============================================================

-- 1. Migrate legacy role names and enforce canonical roles CHECK constraint
UPDATE marslab_schema.users SET role = 'super_admin' WHERE role = 'admin';
UPDATE marslab_schema.users SET role = 'user' WHERE role = 'sales';

ALTER TABLE marslab_schema.users DROP CONSTRAINT IF EXISTS chk_user_valid_role;
ALTER TABLE marslab_schema.users
  ADD CONSTRAINT chk_user_valid_role
  CHECK (role IN ('ceo', 'super_admin', 'dept_admin', 'user', 'infra_manager'));

-- 2. Add Service defaults & margin columns to categories (Section 4.2)
ALTER TABLE marslab_schema.categories
  ADD COLUMN IF NOT EXISTS default_plan_period VARCHAR(50) DEFAULT '1 year',
  ADD COLUMN IF NOT EXISTS default_notice_days INTEGER DEFAULT 30,
  ADD COLUMN IF NOT EXISTS default_purchase_cost NUMERIC(15,2) DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS default_sales_price NUMERIC(15,2) DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS target_margin_pct NUMERIC(5,2) DEFAULT 20.00,
  ADD COLUMN IF NOT EXISTS active BOOLEAN DEFAULT TRUE;

-- Sync active column with is_active if is_active exists
UPDATE marslab_schema.categories SET active = is_active WHERE active IS NULL;

-- 3. Add tenant settings columns to tenants table (Section 4.4, 4.5, D-15, D-16)
ALTER TABLE marslab_schema.tenants
  ADD COLUMN IF NOT EXISTS user_visibility VARCHAR(30) NOT NULL DEFAULT 'service',
  ADD COLUMN IF NOT EXISTS allow_user_view_cost BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS required_renewal_fields JSONB NOT NULL DEFAULT '["client_name", "service", "renewal_date", "client_email"]'::jsonb;

-- Add check constraint on user_visibility
ALTER TABLE marslab_schema.tenants DROP CONSTRAINT IF EXISTS chk_tenant_user_visibility;
ALTER TABLE marslab_schema.tenants
  ADD CONSTRAINT chk_tenant_user_visibility
  CHECK (user_visibility IN ('service', 'department', 'assigned_only'));
