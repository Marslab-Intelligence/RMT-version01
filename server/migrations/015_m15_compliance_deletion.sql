-- Migration 015: Milestone M15 — Compliance & 7-Day Data Deletion Cooling-Off Procedure

CREATE TABLE IF NOT EXISTS marslab_schema.tenant_deletion_requests (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id            UUID NOT NULL REFERENCES marslab_schema.tenants(id) ON DELETE CASCADE,
  requested_by         INTEGER NOT NULL REFERENCES users(id),
  status               VARCHAR(20) NOT NULL DEFAULT 'cooling_off', -- 'cooling_off', 'cancelled', 'purged'
  cooling_off_until    TIMESTAMP WITH TIME ZONE NOT NULL,
  requested_at         TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  cancelled_at         TIMESTAMP WITH TIME ZONE,
  purged_at            TIMESTAMP WITH TIME ZONE,
  audit_reason         TEXT
);

CREATE INDEX IF NOT EXISTS idx_tenant_deletion_tenant ON marslab_schema.tenant_deletion_requests(tenant_id);
CREATE INDEX IF NOT EXISTS idx_tenant_deletion_status ON marslab_schema.tenant_deletion_requests(status);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rmt_app') THEN
    GRANT ALL ON marslab_schema.tenant_deletion_requests TO rmt_app;
  END IF;
END $$;
