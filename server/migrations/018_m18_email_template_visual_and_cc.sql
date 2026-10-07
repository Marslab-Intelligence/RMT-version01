-- Migration 018: Add Visual Styling, Logo, Letter formatting, and Department CC to Email Templates

CREATE TABLE IF NOT EXISTS marslab_schema.tenant_email_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  template_key VARCHAR(100) NOT NULL,
  category VARCHAR(50) NOT NULL DEFAULT 'client_outbound',
  name VARCHAR(255) NOT NULL,
  description TEXT,
  subject TEXT NOT NULL,
  body_html TEXT NOT NULL,
  variables JSONB DEFAULT '[]'::jsonb,
  is_active BOOLEAN DEFAULT true,
  is_custom BOOLEAN DEFAULT false,
  logo_url TEXT,
  logo_size VARCHAR(20) DEFAULT 'medium',
  logo_position VARCHAR(20) DEFAULT 'left',
  font_family VARCHAR(50) DEFAULT 'sans',
  font_size VARCHAR(20) DEFAULT '14px',
  text_align VARCHAR(20) DEFAULT 'left',
  accent_color VARCHAR(30) DEFAULT '#6366f1',
  cc_department_ids JSONB DEFAULT '[]'::jsonb,
  cc_custom_emails JSONB DEFAULT '[]'::jsonb,
  letter_content TEXT,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT tenant_template_key_unique UNIQUE (tenant_id, template_key)
);

ALTER TABLE marslab_schema.tenant_email_templates
  ADD COLUMN IF NOT EXISTS logo_url TEXT,
  ADD COLUMN IF NOT EXISTS logo_size VARCHAR(20) DEFAULT 'medium',
  ADD COLUMN IF NOT EXISTS logo_position VARCHAR(20) DEFAULT 'left',
  ADD COLUMN IF NOT EXISTS font_family VARCHAR(50) DEFAULT 'sans',
  ADD COLUMN IF NOT EXISTS font_size VARCHAR(20) DEFAULT '14px',
  ADD COLUMN IF NOT EXISTS text_align VARCHAR(20) DEFAULT 'left',
  ADD COLUMN IF NOT EXISTS accent_color VARCHAR(30) DEFAULT '#6366f1',
  ADD COLUMN IF NOT EXISTS cc_department_ids JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS cc_custom_emails JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS letter_content TEXT;

ALTER TABLE marslab_schema.tenant_email_templates ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies 
    WHERE schemaname = 'marslab_schema' 
      AND tablename = 'tenant_email_templates' 
      AND policyname = 'tenant_isolation_policy'
  ) THEN
    CREATE POLICY tenant_isolation_policy ON marslab_schema.tenant_email_templates
      USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
  END IF;
END $$;
