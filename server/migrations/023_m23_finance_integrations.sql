-- M23: Finance & accounting integrations (Zoho Books, QuickBooks, Xero, ERPNext, custom REST ...).
--  * quotations created in RMT are posted to the finance tool; quotations created there are pulled in
--  * RMT never creates invoices: it reads them (matched by quotation number), then tracks payments and balance

CREATE TABLE IF NOT EXISTS marslab_schema.finance_integrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES marslab_schema.tenants(id) ON DELETE CASCADE,
  provider VARCHAR(40) NOT NULL,                     -- zoho_books | quickbooks | xero | erpnext | custom_rest
  name VARCHAR(120) NOT NULL,
  auth_type VARCHAR(20) NOT NULL DEFAULT 'oauth',    -- bearer | api_key | basic | oauth | token
  base_url TEXT,
  org_id TEXT,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,         -- non-secret settings (region, endpoints, mappings, switches)
  credentials_enc TEXT,                              -- AES-256-GCM encrypted JSON of secrets; never returned by the API
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  status VARCHAR(20) NOT NULL DEFAULT 'idle',        -- idle | active | error | not_configured
  last_sync_at TIMESTAMP WITH TIME ZONE,
  last_error TEXT,
  error_count INTEGER NOT NULL DEFAULT 0,
  quotation_cursor TIMESTAMP WITH TIME ZONE,
  invoice_cursor TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id, name)
);

-- Which local quotation corresponds to which remote estimate/quotation (idempotency + loop prevention).
CREATE TABLE IF NOT EXISTS marslab_schema.finance_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  integration_id UUID NOT NULL REFERENCES marslab_schema.finance_integrations(id) ON DELETE CASCADE,
  quotation_id INTEGER REFERENCES marslab_schema.quotations(id) ON DELETE CASCADE,
  quotation_number VARCHAR(100),
  remote_id TEXT NOT NULL,
  remote_number TEXT,
  origin VARCHAR(10) NOT NULL DEFAULT 'rmt',          -- rmt (we pushed it) | remote (we pulled it)
  version_pushed INTEGER,
  last_synced_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (integration_id, remote_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_finance_links_quote ON marslab_schema.finance_links (integration_id, quotation_id) WHERE quotation_id IS NOT NULL;

-- The invoice ledger: every invoice we have read, with what was paid and what is still owed.
CREATE TABLE IF NOT EXISTS marslab_schema.finance_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  integration_id UUID NOT NULL REFERENCES marslab_schema.finance_integrations(id) ON DELETE CASCADE,
  remote_id TEXT NOT NULL,
  invoice_number TEXT,
  quotation_number VARCHAR(100),                      -- NULL while unmatched
  match_method VARCHAR(30),                           -- reference | linked_estimate | notes | manual
  client_name TEXT,
  currency VARCHAR(10),
  issue_date DATE,
  due_date DATE,
  total NUMERIC(15,2) NOT NULL DEFAULT 0,
  paid NUMERIC(15,2) NOT NULL DEFAULT 0,
  balance NUMERIC(15,2) NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'unpaid',       -- unpaid | partially_paid | paid | overdue | void | draft
  payments JSONB NOT NULL DEFAULT '[]'::jsonb,
  last_payment_date DATE,
  renewals_updated INTEGER NOT NULL DEFAULT 0,
  first_seen_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  last_synced_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (integration_id, remote_id)
);
CREATE INDEX IF NOT EXISTS idx_finance_invoices_qn ON marslab_schema.finance_invoices (tenant_id, quotation_number);

-- Every push / pull attempt (audit + the "why did it fail" trail).
CREATE TABLE IF NOT EXISTS marslab_schema.finance_sync_log (
  id BIGSERIAL PRIMARY KEY,
  tenant_id UUID NOT NULL,
  integration_id UUID REFERENCES marslab_schema.finance_integrations(id) ON DELETE CASCADE,
  direction VARCHAR(10) NOT NULL,                     -- push | pull | test
  entity VARCHAR(20) NOT NULL,                        -- quotation | invoice | connection
  local_ref TEXT,
  remote_ref TEXT,
  status VARCHAR(10) NOT NULL,                        -- ok | error | skipped
  message TEXT,
  attempts INTEGER DEFAULT 1,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_finance_log_integration ON marslab_schema.finance_sync_log (integration_id, created_at DESC);

ALTER TABLE marslab_schema.quotations
  ADD COLUMN IF NOT EXISTS source VARCHAR(40) NOT NULL DEFAULT 'rmt',
  ADD COLUMN IF NOT EXISTS finance_pushed_at TIMESTAMP WITH TIME ZONE;

ALTER TABLE marslab_schema.renewals
  ADD COLUMN IF NOT EXISTS invoice_balance NUMERIC(15,2),
  ADD COLUMN IF NOT EXISTS finance_synced_at TIMESTAMP WITH TIME ZONE;

-- Row-level security like every other tenant table
DO $$
DECLARE t TEXT;
BEGIN
  FOR t IN SELECT unnest(ARRAY['finance_integrations','finance_links','finance_invoices','finance_sync_log']) LOOP
    EXECUTE format('ALTER TABLE marslab_schema.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON marslab_schema.%I', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation_policy ON marslab_schema.%I
      USING (current_setting('app.bypass_rls', true) = 'on' OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
  END LOOP;
END $$;
