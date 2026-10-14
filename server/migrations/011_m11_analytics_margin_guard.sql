-- Migration 011: Milestone M11 — Analytics, Fiscal Calendar & Margin Guard
-- Creates purchase_cost_history and adds target_margin_pct to tenants

-- ─── 1. Add target_margin_pct to tenants ──────────────────────────────────
ALTER TABLE marslab_schema.tenants
  ADD COLUMN IF NOT EXISTS target_margin_pct NUMERIC(5,2) DEFAULT 20.00;

ALTER TABLE marslab_schema.tenants
  ADD COLUMN IF NOT EXISTS min_margin_pct NUMERIC(5,2) DEFAULT 15.00;

-- ─── 2. Create purchase_cost_history table ────────────────────────────────
CREATE TABLE IF NOT EXISTS marslab_schema.purchase_cost_history (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES marslab_schema.tenants(id) ON DELETE CASCADE,
  renewal_id      INTEGER REFERENCES marslab_schema.renewals(id) ON DELETE SET NULL,
  service         VARCHAR(255),
  product         VARCHAR(255),
  old_cost        NUMERIC(15,2) NOT NULL DEFAULT 0,
  new_cost        NUMERIC(15,2) NOT NULL DEFAULT 0,
  cost_delta      NUMERIC(15,2) NOT NULL DEFAULT 0,
  percent_change  NUMERIC(6,2) NOT NULL DEFAULT 0,
  changed_by      VARCHAR(255),
  created_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_purchase_cost_hist_tenant ON marslab_schema.purchase_cost_history(tenant_id);
CREATE INDEX IF NOT EXISTS idx_purchase_cost_hist_renewal ON marslab_schema.purchase_cost_history(renewal_id);

-- ─── 3. Permissions for rmt_app ───────────────────────────────────────────
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rmt_app') THEN
    GRANT ALL ON marslab_schema.purchase_cost_history TO rmt_app;
  END IF;
END $$;
