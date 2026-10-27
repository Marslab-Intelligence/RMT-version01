-- M35: Integration Hub (ERP / CRM / contract systems) and the customer master ("clients").
CREATE TABLE IF NOT EXISTS marslab_schema.clients (
  id              SERIAL PRIMARY KEY,
  tenant_id       UUID NOT NULL,
  name            VARCHAR(255) NOT NULL,
  normalized_name VARCHAR(255) NOT NULL,
  email           VARCHAR(255),
  phone           VARCHAR(50),
  address         TEXT,
  industry        VARCHAR(120),
  account_owner   VARCHAR(255),
  external_ids    JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id, normalized_name)
);
ALTER TABLE marslab_schema.renewals ADD COLUMN IF NOT EXISTS client_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_renewals_client ON marslab_schema.renewals(client_id) WHERE client_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS marslab_schema.integration_connectors (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL,
  kind              VARCHAR(12) NOT NULL CHECK (kind IN ('erp','crm','contract','custom')),
  provider          VARCHAR(30) NOT NULL DEFAULT 'generic',
  name              VARCHAR(60) NOT NULL,
  base_url          VARCHAR(500),
  auth_type         VARCHAR(20) NOT NULL DEFAULT 'none' CHECK (auth_type IN ('none','api_key','bearer','basic')),
  credentials_enc   TEXT,
  config            JSONB NOT NULL DEFAULT '{}'::jsonb,
  field_mappings    JSONB NOT NULL DEFAULT '{}'::jsonb,
  inbound_secret    VARCHAR(80),
  is_enabled        BOOLEAN NOT NULL DEFAULT TRUE,
  status            VARCHAR(12) NOT NULL DEFAULT 'new' CHECK (status IN ('new','active','error','paused')),
  last_error        TEXT,
  error_count       INTEGER NOT NULL DEFAULT 0,
  circuit_open_until TIMESTAMP,
  cursor            TEXT,
  push_cursor       TIMESTAMP,
  last_run_at       TIMESTAMP,
  created_by        INTEGER,
  created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id, name)
);

CREATE TABLE IF NOT EXISTS marslab_schema.integration_runs (
  id           BIGSERIAL PRIMARY KEY,
  tenant_id    UUID NOT NULL,
  connector_id UUID NOT NULL REFERENCES marslab_schema.integration_connectors(id) ON DELETE CASCADE,
  direction    VARCHAR(10) NOT NULL DEFAULT 'pull',
  trigger      VARCHAR(12) NOT NULL DEFAULT 'schedule',
  status       VARCHAR(10) NOT NULL DEFAULT 'running' CHECK (status IN ('running','ok','partial','failed','skipped')),
  started_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  finished_at  TIMESTAMP,
  seen         INTEGER NOT NULL DEFAULT 0,
  created      INTEGER NOT NULL DEFAULT 0,
  updated      INTEGER NOT NULL DEFAULT 0,
  blocked      INTEGER NOT NULL DEFAULT 0,
  conflicts    INTEGER NOT NULL DEFAULT 0,
  skipped      INTEGER NOT NULL DEFAULT 0,
  errors       JSONB NOT NULL DEFAULT '[]'::jsonb,
  message      TEXT
);
CREATE INDEX IF NOT EXISTS idx_integration_runs_connector ON marslab_schema.integration_runs(connector_id, id DESC);

CREATE TABLE IF NOT EXISTS marslab_schema.external_links (
  tenant_id    UUID NOT NULL,
  connector_id UUID NOT NULL REFERENCES marslab_schema.integration_connectors(id) ON DELETE CASCADE,
  external_id  VARCHAR(200) NOT NULL,
  unique_id    VARCHAR(255) NOT NULL,
  linked_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (connector_id, external_id)
);
CREATE INDEX IF NOT EXISTS idx_external_links_unique ON marslab_schema.external_links(tenant_id, unique_id);

CREATE TABLE IF NOT EXISTS marslab_schema.integration_events (
  tenant_id    UUID NOT NULL,
  connector_id UUID NOT NULL REFERENCES marslab_schema.integration_connectors(id) ON DELETE CASCADE,
  event_id     VARCHAR(120) NOT NULL,
  received_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  status       VARCHAR(10) NOT NULL DEFAULT 'ok',
  PRIMARY KEY (connector_id, event_id)
);

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['clients','integration_connectors','integration_runs','external_links','integration_events'] LOOP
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
