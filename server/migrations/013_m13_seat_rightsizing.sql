-- Migration 013: Milestone M13 — Seat Right-Sizing
-- Provides schema for encrypted cloud connectors (Microsoft Graph, Google Admin SDK)
-- and seat utilization analytics with optimization recommendations.

CREATE TABLE IF NOT EXISTS marslab_schema.client_integrations (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES marslab_schema.tenants(id) ON DELETE CASCADE,
  renewal_id      INTEGER REFERENCES marslab_schema.renewals(id) ON DELETE CASCADE,
  client_name     VARCHAR(255) NOT NULL,
  provider        VARCHAR(50) NOT NULL,       -- 'microsoft_graph', 'google_workspace'
  credentials_enc TEXT NOT NULL,              -- AES-256-GCM encrypted connector config
  scopes          TEXT[] NOT NULL DEFAULT ARRAY['read_only'],
  is_active       BOOLEAN DEFAULT TRUE,
  last_sync_at    TIMESTAMP WITH TIME ZONE,
  created_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_client_integrations_tenant ON marslab_schema.client_integrations(tenant_id);
CREATE INDEX IF NOT EXISTS idx_client_integrations_renewal ON marslab_schema.client_integrations(renewal_id);

CREATE TABLE IF NOT EXISTS marslab_schema.seat_analytics (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id               UUID NOT NULL REFERENCES marslab_schema.tenants(id) ON DELETE CASCADE,
  integration_id          UUID NOT NULL REFERENCES marslab_schema.client_integrations(id) ON DELETE CASCADE,
  renewal_id              INTEGER REFERENCES marslab_schema.renewals(id) ON DELETE SET NULL,
  provider                VARCHAR(50) NOT NULL,
  sku_name                VARCHAR(255) NOT NULL,
  licensed_seats          INTEGER NOT NULL DEFAULT 0,
  assigned_seats          INTEGER NOT NULL DEFAULT 0,
  inactive_30d_seats      INTEGER NOT NULL DEFAULT 0,
  unassigned_seats        INTEGER NOT NULL DEFAULT 0,
  suggested_seats         INTEGER NOT NULL DEFAULT 0,
  unit_cost               NUMERIC(10,2) DEFAULT 0,
  potential_savings       NUMERIC(12,2) DEFAULT 0,
  recommendation_note     TEXT,
  snapshot_date           DATE DEFAULT CURRENT_DATE,
  created_at              TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_seat_analytics_tenant ON marslab_schema.seat_analytics(tenant_id);
CREATE INDEX IF NOT EXISTS idx_seat_analytics_integration ON marslab_schema.seat_analytics(integration_id);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rmt_app') THEN
    GRANT ALL ON marslab_schema.client_integrations TO rmt_app;
    GRANT ALL ON marslab_schema.seat_analytics TO rmt_app;
  END IF;
END $$;
