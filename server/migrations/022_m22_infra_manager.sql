-- M22: "Infra Manager" profile — a read-only role that sees only renewal facts (no commercials)
-- for the departments the Super Admin ticks. One active Infra Manager per organisation, on every plan.

-- Role list (initDb and migration 005 re-apply this constraint on every boot: keep all copies in sync).
ALTER TABLE marslab_schema.users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE marslab_schema.users ADD CONSTRAINT users_role_check
  CHECK (role IN ('ceo', 'super_admin', 'dept_admin', 'user', 'infra_manager'));

-- At most one ACTIVE Infra Manager per tenant.
CREATE UNIQUE INDEX IF NOT EXISTS uq_one_infra_manager_per_tenant
  ON marslab_schema.users (tenant_id) WHERE role = 'infra_manager' AND is_active = TRUE;

-- Which departments an Infra Manager may see.
CREATE TABLE IF NOT EXISTS marslab_schema.infra_manager_departments (
  tenant_id     UUID    NOT NULL,
  user_id       INTEGER NOT NULL REFERENCES marslab_schema.users(id) ON DELETE CASCADE,
  department_id INTEGER NOT NULL REFERENCES marslab_schema.departments(id) ON DELETE CASCADE,
  created_at    TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, department_id)
);
CREATE INDEX IF NOT EXISTS idx_infra_dept_tenant ON marslab_schema.infra_manager_departments (tenant_id);

-- Client details shown to the Infra Manager when they open a client.
ALTER TABLE marslab_schema.renewals
  ADD COLUMN IF NOT EXISTS contact_person VARCHAR(255),
  ADD COLUMN IF NOT EXISTS client_address TEXT;
