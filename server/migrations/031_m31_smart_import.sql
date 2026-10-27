-- M31: Smart Import — batch history (with undo) and remembered column mappings.
CREATE TABLE IF NOT EXISTS marslab_schema.import_batches (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID NOT NULL,
  user_id      INTEGER,
  user_name    VARCHAR(255),
  file_name    VARCHAR(500),
  file_type    VARCHAR(20),
  total_rows   INTEGER NOT NULL DEFAULT 0,
  imported     INTEGER NOT NULL DEFAULT 0,
  updated      INTEGER NOT NULL DEFAULT 0,
  skipped      INTEGER NOT NULL DEFAULT 0,
  held_back    INTEGER NOT NULL DEFAULT 0,
  quality_score INTEGER,
  mapping      JSONB DEFAULT '{}'::jsonb,
  summary      JSONB DEFAULT '{}'::jsonb,
  undone_at    TIMESTAMP,
  created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_import_batches_tenant ON marslab_schema.import_batches(tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS marslab_schema.import_mapping_templates (
  id          SERIAL PRIMARY KEY,
  tenant_id   UUID NOT NULL,
  signature   VARCHAR(64) NOT NULL,
  name        VARCHAR(255),
  mapping     JSONB NOT NULL DEFAULT '{}'::jsonb,
  used_count  INTEGER NOT NULL DEFAULT 1,
  updated_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id, signature)
);

ALTER TABLE marslab_schema.renewals ADD COLUMN IF NOT EXISTS import_batch_id UUID;
CREATE INDEX IF NOT EXISTS idx_renewals_import_batch ON marslab_schema.renewals(import_batch_id) WHERE import_batch_id IS NOT NULL;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rmt_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON marslab_schema.import_batches TO rmt_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON marslab_schema.import_mapping_templates TO rmt_app;
    GRANT USAGE, SELECT ON SEQUENCE marslab_schema.import_mapping_templates_id_seq TO rmt_app;
  END IF;
END $$;

ALTER TABLE marslab_schema.import_batches ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON marslab_schema.import_batches;
CREATE POLICY tenant_isolation_policy ON marslab_schema.import_batches
  USING (current_setting('app.bypass_rls', true) = 'on' OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE marslab_schema.import_mapping_templates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON marslab_schema.import_mapping_templates;
CREATE POLICY tenant_isolation_policy ON marslab_schema.import_mapping_templates
  USING (current_setting('app.bypass_rls', true) = 'on' OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
