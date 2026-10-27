-- M34: guided onboarding (saved + resumable) and system-of-record rules, sync freshness, conflicts and audit.
CREATE TABLE IF NOT EXISTS marslab_schema.onboarding_sessions (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID NOT NULL,
  status       VARCHAR(12) NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','abandoned')),
  step         INTEGER NOT NULL DEFAULT 1,
  data         JSONB NOT NULL DEFAULT '{}'::jsonb,
  started_by   INTEGER,
  started_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  completed_at TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_onboarding_active ON marslab_schema.onboarding_sessions(tenant_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS marslab_schema.data_ownership (
  tenant_id     UUID NOT NULL,
  element       VARCHAR(60) NOT NULL,
  owner_system  VARCHAR(20) NOT NULL DEFAULT 'rmt' CHECK (owner_system IN ('rmt','erp','crm','finance','contract','custom')),
  direction     VARCHAR(15) NOT NULL DEFAULT 'none' CHECK (direction IN ('none','inbound','outbound','bidirectional')),
  conflict_rule VARCHAR(20) NOT NULL DEFAULT 'source_wins' CHECK (conflict_rule IN ('source_wins','rmt_wins','last_write_wins','manual')),
  updated_by    INTEGER,
  updated_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, element)
);

CREATE TABLE IF NOT EXISTS marslab_schema.sync_freshness (
  tenant_id       UUID NOT NULL,
  source          VARCHAR(30) NOT NULL,
  last_attempt_at TIMESTAMP,
  last_success_at TIMESTAMP,
  last_error      TEXT,
  error_count     INTEGER NOT NULL DEFAULT 0,
  records_in      BIGINT NOT NULL DEFAULT 0,
  records_out     BIGINT NOT NULL DEFAULT 0,
  expected_every_minutes INTEGER NOT NULL DEFAULT 1440,
  PRIMARY KEY (tenant_id, source)
);

CREATE TABLE IF NOT EXISTS marslab_schema.sync_audit (
  id          BIGSERIAL PRIMARY KEY,
  tenant_id   UUID NOT NULL,
  source      VARCHAR(30) NOT NULL,
  unique_id   VARCHAR(255),
  element     VARCHAR(60),
  action      VARCHAR(20) NOT NULL CHECK (action IN ('applied','blocked','conflict','override','unchanged')),
  old_value   TEXT,
  new_value   TEXT,
  reason      VARCHAR(255),
  at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_sync_audit_tenant ON marslab_schema.sync_audit(tenant_id, at DESC);

CREATE TABLE IF NOT EXISTS marslab_schema.sync_conflicts (
  id             SERIAL PRIMARY KEY,
  tenant_id      UUID NOT NULL,
  source         VARCHAR(30) NOT NULL,
  unique_id      VARCHAR(255) NOT NULL,
  element        VARCHAR(60) NOT NULL,
  rmt_value      TEXT,
  external_value TEXT,
  status         VARCHAR(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','use_rmt','use_external')),
  created_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  resolved_by    INTEGER,
  resolved_at    TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_sync_conflicts_pending ON marslab_schema.sync_conflicts(tenant_id, status);

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['onboarding_sessions','data_ownership','sync_freshness','sync_audit','sync_conflicts'] LOOP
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
