-- M32: Renewal Intelligence — explainable risk scores (+history), anomaly detection with an investigation
-- workflow, next-best-action tracking, and per-tenant configuration.
CREATE TABLE IF NOT EXISTS marslab_schema.intel_config (
  tenant_id   UUID PRIMARY KEY,
  industry    VARCHAR(40) NOT NULL DEFAULT 'software',
  risk        JSONB NOT NULL DEFAULT '{}'::jsonb,
  anomaly     JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by  INTEGER,
  updated_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS marslab_schema.renewal_risk (
  renewal_id   INTEGER PRIMARY KEY REFERENCES marslab_schema.renewals(id) ON DELETE CASCADE,
  tenant_id    UUID NOT NULL,
  score        INTEGER NOT NULL,
  tier         VARCHAR(12) NOT NULL,
  factors      JSONB NOT NULL DEFAULT '[]'::jsonb,
  summary      TEXT,
  computed_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_renewal_risk_tenant_tier ON marslab_schema.renewal_risk(tenant_id, tier, score DESC);

CREATE TABLE IF NOT EXISTS marslab_schema.renewal_risk_history (
  id           SERIAL PRIMARY KEY,
  renewal_id   INTEGER NOT NULL REFERENCES marslab_schema.renewals(id) ON DELETE CASCADE,
  tenant_id    UUID NOT NULL,
  score        INTEGER NOT NULL,
  tier         VARCHAR(12) NOT NULL,
  recorded_on  DATE NOT NULL DEFAULT CURRENT_DATE,
  UNIQUE (renewal_id, recorded_on)
);

CREATE TABLE IF NOT EXISTS marslab_schema.renewal_anomalies (
  id             SERIAL PRIMARY KEY,
  tenant_id      UUID NOT NULL,
  renewal_id     INTEGER NOT NULL REFERENCES marslab_schema.renewals(id) ON DELETE CASCADE,
  type           VARCHAR(40) NOT NULL,
  severity       VARCHAR(10) NOT NULL CHECK (severity IN ('critical', 'high', 'medium', 'low')),
  title          VARCHAR(255) NOT NULL,
  details        JSONB NOT NULL DEFAULT '{}'::jsonb,
  recommendation TEXT,
  fingerprint    VARCHAR(200) NOT NULL DEFAULT '',
  status         VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'approved', 'action_taken', 'needs_review', 'auto_cleared')),
  notes          TEXT,
  detected_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  last_seen_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  reviewed_by    INTEGER,
  reviewed_at    TIMESTAMP,
  UNIQUE (renewal_id, type, fingerprint)
);
CREATE INDEX IF NOT EXISTS idx_renewal_anomalies_tenant ON marslab_schema.renewal_anomalies(tenant_id, status, severity);

CREATE TABLE IF NOT EXISTS marslab_schema.renewal_actions (
  id               SERIAL PRIMARY KEY,
  tenant_id        UUID NOT NULL,
  renewal_id       INTEGER NOT NULL REFERENCES marslab_schema.renewals(id) ON DELETE CASCADE,
  action_type      VARCHAR(40) NOT NULL,
  title            VARCHAR(255) NOT NULL,
  reason           TEXT,
  priority         VARCHAR(10) NOT NULL DEFAULT 'normal' CHECK (priority IN ('critical', 'high', 'medium', 'normal')),
  owner_role       VARCHAR(30),
  owner_user_id    INTEGER,
  owner_name       VARCHAR(255),
  assigned_manually BOOLEAN NOT NULL DEFAULT FALSE,
  due_date         DATE,
  status           VARCHAR(15) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'dismissed', 'superseded')),
  created_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  completed_at     TIMESTAMP,
  completed_by     INTEGER,
  completion_note  TEXT
);
CREATE INDEX IF NOT EXISTS idx_renewal_actions_open ON marslab_schema.renewal_actions(tenant_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_renewal_actions_renewal ON marslab_schema.renewal_actions(renewal_id, status);

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['intel_config', 'renewal_risk', 'renewal_risk_history', 'renewal_anomalies', 'renewal_actions'] LOOP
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
