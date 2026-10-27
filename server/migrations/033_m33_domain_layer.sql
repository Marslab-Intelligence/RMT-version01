-- M33: Configurable domain layer — industry templates, custom attributes, renewal types, terminology,
-- workflow stages, approval/escalation rules and closure reasons. Extension data is keyed by the renewal's
-- unique_id (not its row id) so it survives trash → restore.
CREATE TABLE IF NOT EXISTS marslab_schema.tenant_config (
  tenant_id    UUID PRIMARY KEY,
  industry     VARCHAR(40) NOT NULL DEFAULT 'software',
  terminology  JSONB NOT NULL DEFAULT '{}'::jsonb,
  features     JSONB NOT NULL DEFAULT '{}'::jsonb,
  onboarding   JSONB NOT NULL DEFAULT '{}'::jsonb,
  seeded       BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS marslab_schema.custom_field_defs (
  id          SERIAL PRIMARY KEY,
  tenant_id   UUID NOT NULL,
  entity      VARCHAR(20) NOT NULL DEFAULT 'renewal',
  key         VARCHAR(60) NOT NULL,
  label       VARCHAR(120) NOT NULL,
  type        VARCHAR(20) NOT NULL DEFAULT 'text' CHECK (type IN ('text','textarea','number','date','select','boolean','email','url')),
  options     JSONB NOT NULL DEFAULT '[]'::jsonb,
  required    BOOLEAN NOT NULL DEFAULT FALSE,
  show_in_list BOOLEAN NOT NULL DEFAULT FALSE,
  help        VARCHAR(255),
  position    INTEGER NOT NULL DEFAULT 0,
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (tenant_id, entity, key)
);

CREATE TABLE IF NOT EXISTS marslab_schema.renewal_types (
  id            SERIAL PRIMARY KEY,
  tenant_id     UUID NOT NULL,
  key           VARCHAR(60) NOT NULL,
  name          VARCHAR(120) NOT NULL,
  category      VARCHAR(40) NOT NULL DEFAULT 'contract',
  pricing_model VARCHAR(30) NOT NULL DEFAULT 'subscription',
  notice_days   INTEGER NOT NULL DEFAULT 30,
  position      INTEGER NOT NULL DEFAULT 0,
  active        BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (tenant_id, key)
);

CREATE TABLE IF NOT EXISTS marslab_schema.renewal_ext (
  tenant_id       UUID NOT NULL,
  unique_id       VARCHAR(255) NOT NULL,
  renewal_type_id INTEGER,
  pricing_model   VARCHAR(30),
  currency        VARCHAR(3),
  tax_percent     NUMERIC(6,2),
  discount_percent NUMERIC(6,2),
  stage_key       VARCHAR(60),
  closure_reason  VARCHAR(255),
  data            JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, unique_id)
);

CREATE TABLE IF NOT EXISTS marslab_schema.workflow_stages (
  id         SERIAL PRIMARY KEY,
  tenant_id  UUID NOT NULL,
  key        VARCHAR(60) NOT NULL,
  label      VARCHAR(120) NOT NULL,
  kind       VARCHAR(15) NOT NULL CHECK (kind IN ('open','engaged','quote','approval','won','lost','cancelled')),
  position   INTEGER NOT NULL DEFAULT 0,
  active     BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (tenant_id, key)
);

CREATE TABLE IF NOT EXISTS marslab_schema.closure_reasons (
  id         SERIAL PRIMARY KEY,
  tenant_id  UUID NOT NULL,
  kind       VARCHAR(15) NOT NULL CHECK (kind IN ('won','lost','cancelled')),
  label      VARCHAR(255) NOT NULL,
  position   INTEGER NOT NULL DEFAULT 0,
  active     BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (tenant_id, kind, label)
);

CREATE TABLE IF NOT EXISTS marslab_schema.approval_rules (
  id            SERIAL PRIMARY KEY,
  tenant_id     UUID NOT NULL,
  name          VARCHAR(160) NOT NULL,
  min_value     NUMERIC(15,2) NOT NULL DEFAULT 0,
  category_id   INTEGER,
  approver_role VARCHAR(20) NOT NULL DEFAULT 'dept_admin' CHECK (approver_role IN ('dept_admin','super_admin')),
  active        BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS marslab_schema.stage_approvals (
  id            SERIAL PRIMARY KEY,
  tenant_id     UUID NOT NULL,
  unique_id     VARCHAR(255) NOT NULL,
  renewal_id    INTEGER,
  rule_id       INTEGER,
  to_stage      VARCHAR(60) NOT NULL,
  requested_by  INTEGER,
  note          TEXT,
  status        VARCHAR(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  decided_by    INTEGER,
  decided_at    TIMESTAMP,
  decision_note TEXT,
  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_stage_approvals_pending ON marslab_schema.stage_approvals(tenant_id, status);

CREATE TABLE IF NOT EXISTS marslab_schema.escalation_rules (
  id          SERIAL PRIMARY KEY,
  tenant_id   UUID NOT NULL,
  name        VARCHAR(160) NOT NULL,
  days_before INTEGER NOT NULL DEFAULT 14,
  stage_kinds JSONB NOT NULL DEFAULT '["open","engaged","quote"]'::jsonb,
  notify_role VARCHAR(20) NOT NULL DEFAULT 'dept_admin' CHECK (notify_role IN ('dept_admin','super_admin','owner')),
  message     VARCHAR(255),
  active      BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS marslab_schema.escalation_log (
  tenant_id  UUID NOT NULL,
  rule_id    INTEGER NOT NULL,
  unique_id  VARCHAR(255) NOT NULL,
  fired_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, rule_id, unique_id)
);

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['tenant_config','custom_field_defs','renewal_types','renewal_ext','workflow_stages','closure_reasons','approval_rules','stage_approvals','escalation_rules','escalation_log'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rmt_app') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON marslab_schema.%I TO rmt_app', t);
    END IF;
    EXECUTE format('ALTER TABLE marslab_schema.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON marslab_schema.%I', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation_policy ON marslab_schema.%I
      USING (current_setting('app.bypass_rls', true) = 'on' OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rmt_app') THEN
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA marslab_schema TO rmt_app;
  END IF;
END $$;
