-- M36: Self-Learning Schema Memory for Smart Import
-- Remembers per-header field mappings per tenant so custom column names are recognised forever.

CREATE TABLE IF NOT EXISTS marslab_schema.smart_import_mappings (
  id                SERIAL PRIMARY KEY,
  tenant_id         UUID NOT NULL,
  raw_header        VARCHAR(255) NOT NULL,
  normalized_header VARCHAR(255) NOT NULL,
  field_key         VARCHAR(100) NOT NULL,
  usage_count       INTEGER NOT NULL DEFAULT 1,
  created_at        TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  last_used_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id, normalized_header)
);

CREATE INDEX IF NOT EXISTS idx_smart_import_mappings_tenant 
  ON marslab_schema.smart_import_mappings(tenant_id, normalized_header);

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rmt_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON marslab_schema.smart_import_mappings TO rmt_app;
    GRANT USAGE, SELECT ON SEQUENCE marslab_schema.smart_import_mappings_id_seq TO rmt_app;
  END IF;
END $$;

ALTER TABLE marslab_schema.smart_import_mappings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON marslab_schema.smart_import_mappings;
CREATE POLICY tenant_isolation_policy ON marslab_schema.smart_import_mappings
  USING (current_setting('app.bypass_rls', true) = 'on' OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
