-- Migration 016: Plan Upgrade/Downgrade Request & Master Console Approval Flow
-- When a tenant requests a plan upgrade or downgrade, it creates a request (concern)
-- for the Master Console. Once the Master Admin approves, the plan is scheduled to start
-- after the current plan completes (at current_period_end).

CREATE TABLE IF NOT EXISTS platform.plan_change_requests (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id              UUID NOT NULL REFERENCES marslab_schema.tenants(id) ON DELETE CASCADE,
  requested_by_user_id   VARCHAR(255),
  requested_by_name      VARCHAR(255),
  requested_by_email     VARCHAR(255),
  request_type           VARCHAR(20) NOT NULL CHECK (request_type IN ('upgrade', 'downgrade')),
  current_plan_id        UUID NOT NULL REFERENCES platform.plans(id),
  target_plan_id         UUID NOT NULL REFERENCES platform.plans(id),
  billing_cycle          VARCHAR(20) NOT NULL DEFAULT 'monthly' CHECK (billing_cycle IN ('monthly', 'yearly')),
  status                 VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'applied', 'cancelled')),
  reason                 TEXT,
  effective_date         TIMESTAMP WITH TIME ZONE,
  reviewed_by            UUID REFERENCES platform.master_admins(id) ON DELETE SET NULL,
  reviewed_at            TIMESTAMP WITH TIME ZONE,
  review_notes           TEXT,
  created_at             TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at             TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_plan_change_requests_tenant ON platform.plan_change_requests(tenant_id);
CREATE INDEX IF NOT EXISTS idx_plan_change_requests_status ON platform.plan_change_requests(status);
CREATE INDEX IF NOT EXISTS idx_plan_change_requests_created ON platform.plan_change_requests(created_at DESC);

ALTER TABLE platform.tenant_subscriptions
  ADD COLUMN IF NOT EXISTS active_request_id UUID REFERENCES platform.plan_change_requests(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rmt_app') THEN
    GRANT USAGE ON SCHEMA platform TO rmt_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON platform.plan_change_requests TO rmt_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rmt_platform') THEN
    GRANT USAGE ON SCHEMA platform TO rmt_platform;
    GRANT SELECT, INSERT, UPDATE, DELETE ON platform.plan_change_requests TO rmt_platform;
  END IF;
END $$;
