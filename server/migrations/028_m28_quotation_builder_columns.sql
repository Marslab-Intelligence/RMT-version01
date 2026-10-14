-- M28: columns/table the quotation builder already writes (they existed only on a hand-patched database,
-- so a fresh install or sandbox failed with: column "branch" of relation "quotations" does not exist).
ALTER TABLE marslab_schema.quotations
  ADD COLUMN IF NOT EXISTS branch            VARCHAR(255) DEFAULT 'Head Office',
  ADD COLUMN IF NOT EXISTS reference_number  VARCHAR(255),
  ADD COLUMN IF NOT EXISTS quote_date        DATE DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS salesperson       VARCHAR(255),
  ADD COLUMN IF NOT EXISTS project_name      VARCHAR(255),
  ADD COLUMN IF NOT EXISTS subject           TEXT,
  ADD COLUMN IF NOT EXISTS customer_notes    TEXT,
  ADD COLUMN IF NOT EXISTS terms_conditions  TEXT,
  ADD COLUMN IF NOT EXISTS discount_percent  NUMERIC DEFAULT 0,
  ADD COLUMN IF NOT EXISTS discount_amount   NUMERIC DEFAULT 0,
  ADD COLUMN IF NOT EXISTS tds_tcs_type      VARCHAR(20),
  ADD COLUMN IF NOT EXISTS tds_tcs_rate      NUMERIC,
  ADD COLUMN IF NOT EXISTS tds_tcs_amount    NUMERIC DEFAULT 0,
  ADD COLUMN IF NOT EXISTS adjustment        NUMERIC DEFAULT 0,
  ADD COLUMN IF NOT EXISTS round_off         NUMERIC DEFAULT 0,
  ADD COLUMN IF NOT EXISTS attachments       JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS pdf_template      VARCHAR(50) DEFAULT 'WOD',
  ADD COLUMN IF NOT EXISTS custom_fields     JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS branding          JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS template_id       VARCHAR(100) DEFAULT 'executive_msp';

CREATE TABLE IF NOT EXISTS marslab_schema.quotation_templates (
  id            SERIAL PRIMARY KEY,
  template_key  VARCHAR(100) NOT NULL,
  name          VARCHAR(255) NOT NULL,
  description   TEXT,
  layout_type   VARCHAR(50) DEFAULT 'system',
  branding      JSONB DEFAULT '{}'::jsonb,
  custom_fields JSONB DEFAULT '[]'::jsonb,
  template_html TEXT,
  css_theme     JSONB DEFAULT '{}'::jsonb,
  is_default    BOOLEAN DEFAULT FALSE,
  tenant_id     UUID,
  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rmt_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON marslab_schema.quotation_templates TO rmt_app;
    GRANT USAGE, SELECT ON SEQUENCE marslab_schema.quotation_templates_id_seq TO rmt_app;
  END IF;
END $$;
ALTER TABLE marslab_schema.quotation_templates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON marslab_schema.quotation_templates;
CREATE POLICY tenant_isolation_policy ON marslab_schema.quotation_templates
  USING (current_setting('app.bypass_rls', true) = 'on' OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
