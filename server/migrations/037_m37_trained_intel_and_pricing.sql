-- M37: Trained Predictive Churn & Pricing Intelligence
-- Stores calibrated ML/Bayesian model coefficients and dynamic renewal pricing recommendations per tenant.

CREATE TABLE IF NOT EXISTS marslab_schema.renewal_intel_models (
  id           SERIAL PRIMARY KEY,
  tenant_id    UUID NOT NULL,
  weights      JSONB NOT NULL DEFAULT '{}'::jsonb,
  metrics      JSONB NOT NULL DEFAULT '{}'::jsonb,
  status       VARCHAR(50) NOT NULL DEFAULT 'active',
  trained_at   TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  created_at   TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_renewal_intel_models_tenant 
  ON marslab_schema.renewal_intel_models(tenant_id, trained_at DESC);

CREATE TABLE IF NOT EXISTS marslab_schema.renewal_pricing_recommendations (
  id                SERIAL PRIMARY KEY,
  tenant_id         UUID NOT NULL,
  renewal_id        INTEGER NOT NULL REFERENCES marslab_schema.renewals(id) ON DELETE CASCADE,
  current_value     NUMERIC(14, 2) NOT NULL DEFAULT 0,
  recommended_value NUMERIC(14, 2) NOT NULL DEFAULT 0,
  uplift_pct        NUMERIC(6, 2) NOT NULL DEFAULT 0,
  strategy          VARCHAR(50) NOT NULL DEFAULT 'standard_cpi',
  reasoning         TEXT NOT NULL,
  confidence        NUMERIC(5, 2) NOT NULL DEFAULT 0.85,
  updated_at        TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id, renewal_id)
);

CREATE INDEX IF NOT EXISTS idx_renewal_pricing_tenant_renewal 
  ON marslab_schema.renewal_pricing_recommendations(tenant_id, renewal_id);

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rmt_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON marslab_schema.renewal_intel_models TO rmt_app;
    GRANT USAGE, SELECT ON SEQUENCE marslab_schema.renewal_intel_models_id_seq TO rmt_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON marslab_schema.renewal_pricing_recommendations TO rmt_app;
    GRANT USAGE, SELECT ON SEQUENCE marslab_schema.renewal_pricing_recommendations_id_seq TO rmt_app;
  END IF;
END $$;

ALTER TABLE marslab_schema.renewal_intel_models ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON marslab_schema.renewal_intel_models;
CREATE POLICY tenant_isolation_policy ON marslab_schema.renewal_intel_models
  USING (current_setting('app.bypass_rls', true) = 'on' OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE marslab_schema.renewal_pricing_recommendations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON marslab_schema.renewal_pricing_recommendations;
CREATE POLICY tenant_isolation_policy ON marslab_schema.renewal_pricing_recommendations
  USING (current_setting('app.bypass_rls', true) = 'on' OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
