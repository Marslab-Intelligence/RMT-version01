-- Migration 007: Milestone M6 — Plans, Limits, Usage Meter, Subscription State Machine
-- Creates platform.plans, platform.tenant_subscriptions, tenant_usage tables
-- and seeds the four default plans.

-- ─── 1. Platform schema (isolated from tenant data) ─────────────────────────
CREATE SCHEMA IF NOT EXISTS platform;

-- ─── 2. Plans table (data-driven, master-admin editable) ────────────────────
CREATE TABLE IF NOT EXISTS platform.plans (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name            VARCHAR(50)  UNIQUE NOT NULL,  -- 'trial', 'starter', 'growth', 'business', 'enterprise'
  display_name    VARCHAR(100) NOT NULL,
  price_monthly   NUMERIC(12,2) DEFAULT 0,        -- excl. GST
  price_yearly    NUMERIC(12,2) DEFAULT 0,         -- = 10 × monthly per spec
  max_users       INTEGER DEFAULT 4,
  max_departments INTEGER DEFAULT 1,               -- NULL = unlimited
  max_renewals    INTEGER DEFAULT 500,             -- NULL = unlimited; "active renewals excludes trashed"
  trial_days      INTEGER DEFAULT 0,
  features        JSONB DEFAULT '{}'::jsonb,       -- feature flags: whatsapp, api_keys, field_visits, ip_allowlist …
  sort_order      INTEGER DEFAULT 0,
  is_active       BOOLEAN DEFAULT TRUE,
  created_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Seed default plans (idempotent)
INSERT INTO platform.plans (name, display_name, price_monthly, price_yearly, max_users, max_departments, max_renewals, trial_days, features, sort_order)
VALUES
  ('trial',      'Trial',      0,      0,      4,    1,    500,   7,
   '{"core":true,"reminder_timeline":true,"client_portal":true,"import_export":true,"notice_alerts":true,"email_opt_out":true}'::jsonb, 0),

  ('starter',    'Starter',    2999,   29990,  4,    1,    500,   0,
   '{"core":true,"reminder_timeline":true,"client_portal":true,"import_export":true,"notice_alerts":true,"email_opt_out":true}'::jsonb, 1),

  ('growth',     'Growth',     9999,   99990,  10,   3,    3000,  0,
   '{"core":true,"reminder_timeline":true,"client_portal":true,"import_export":true,"notice_alerts":true,"email_opt_out":true,"pay_now":true,"whatsapp":true,"margin_guard":true,"health_score":true,"forecast":true,"e_approval":true,"seat_rightsizing":true,"custom_sender":true,"api_keys":true,"webhooks":true}'::jsonb, 2),

  ('business',   'Business',   24999,  249990, 25,   NULL, 10000, 0,
   '{"core":true,"reminder_timeline":true,"client_portal":true,"import_export":true,"notice_alerts":true,"email_opt_out":true,"pay_now":true,"whatsapp":true,"margin_guard":true,"health_score":true,"forecast":true,"e_approval":true,"seat_rightsizing":true,"custom_sender":true,"api_keys":true,"webhooks":true,"ip_allowlist":true,"sso":true,"field_visits":true,"priority_support":true,"private_deployment":true}'::jsonb, 3),

  ('enterprise', 'Enterprise', 0,      0,      NULL, NULL, NULL,  0,
   '{"core":true,"reminder_timeline":true,"client_portal":true,"import_export":true,"notice_alerts":true,"email_opt_out":true,"pay_now":true,"whatsapp":true,"margin_guard":true,"health_score":true,"forecast":true,"e_approval":true,"seat_rightsizing":true,"custom_sender":true,"api_keys":true,"webhooks":true,"ip_allowlist":true,"sso":true,"field_visits":true,"priority_support":true,"private_deployment":true,"sla":true}'::jsonb, 4)
ON CONFLICT (name) DO UPDATE SET
  display_name    = EXCLUDED.display_name,
  price_monthly   = EXCLUDED.price_monthly,
  price_yearly    = EXCLUDED.price_yearly,
  max_users       = EXCLUDED.max_users,
  max_departments = EXCLUDED.max_departments,
  max_renewals    = EXCLUDED.max_renewals,
  trial_days      = EXCLUDED.trial_days,
  features        = EXCLUDED.features,
  sort_order      = EXCLUDED.sort_order,
  updated_at      = CURRENT_TIMESTAMP;

-- ─── 3. Tenant subscriptions (state machine) ─────────────────────────────────
CREATE TABLE IF NOT EXISTS platform.tenant_subscriptions (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id             UUID NOT NULL,              -- references marslab_schema.tenants
  plan_id               UUID NOT NULL REFERENCES platform.plans(id),
  billing_cycle         VARCHAR(20) DEFAULT 'monthly' CHECK (billing_cycle IN ('monthly','yearly')),
  status                VARCHAR(30) NOT NULL DEFAULT 'trialing'
                        CHECK (status IN ('trialing','trial_expired','active','past_due','suspended','pending_deletion','deleted','cancelled')),
  trial_ends_at         TIMESTAMP WITH TIME ZONE,
  current_period_start  TIMESTAMP WITH TIME ZONE,
  current_period_end    TIMESTAMP WITH TIME ZONE,
  grace_days            INTEGER DEFAULT 0,
  -- payment provider identifiers (never store card/CVV)
  provider              VARCHAR(30) DEFAULT 'razorpay',
  provider_customer_id  VARCHAR(200),
  provider_sub_id       VARCHAR(200),
  payment_network       VARCHAR(50),
  last_four             VARCHAR(4),
  auto_renew            BOOLEAN DEFAULT TRUE,
  cancelled_at          TIMESTAMP WITH TIME ZONE,
  pending_deletion_at   TIMESTAMP WITH TIME ZONE,
  deleted_at            TIMESTAMP WITH TIME ZONE,
  master_note           TEXT,
  created_at            TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at            TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id)   -- one active subscription per tenant
);

-- Seed MarsLab on 'business' plan (active, no trial)
DO $$
DECLARE
  marslab_id  UUID;
  business_id UUID;
BEGIN
  SELECT id INTO marslab_id FROM marslab_schema.tenants WHERE slug = 'marslab';
  SELECT id INTO business_id FROM platform.plans WHERE name = 'business';

  IF marslab_id IS NOT NULL AND business_id IS NOT NULL THEN
    INSERT INTO platform.tenant_subscriptions
      (tenant_id, plan_id, billing_cycle, status, current_period_start, current_period_end)
    VALUES
      (marslab_id, business_id, 'yearly', 'active',
       DATE_TRUNC('month', CURRENT_TIMESTAMP),
       DATE_TRUNC('month', CURRENT_TIMESTAMP) + INTERVAL '1 year')
    ON CONFLICT (tenant_id) DO NOTHING;
  END IF;
END $$;

-- ─── 4. Subscription event log (audit trail for state transitions) ───────────
CREATE TABLE IF NOT EXISTS platform.subscription_events (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL,
  sub_id      UUID REFERENCES platform.tenant_subscriptions(id) ON DELETE SET NULL,
  event_type  VARCHAR(60) NOT NULL,  -- 'trial_started','trial_expired','plan_changed','payment_failed', etc.
  old_status  VARCHAR(30),
  new_status  VARCHAR(30),
  actor_id    UUID,                  -- master admin or system
  actor_type  VARCHAR(20) DEFAULT 'system',
  note        TEXT,
  payload     JSONB DEFAULT '{}'::jsonb,
  created_at  TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_sub_events_tenant ON platform.subscription_events(tenant_id);
CREATE INDEX IF NOT EXISTS idx_sub_events_created ON platform.subscription_events(created_at DESC);

-- ─── 5. Tenant usage counters ────────────────────────────────────────────────
-- Real-time usage tracking per tenant, updated transactionally on each create/delete.
CREATE TABLE IF NOT EXISTS marslab_schema.tenant_usage (
  tenant_id        UUID PRIMARY KEY,   -- references marslab_schema.tenants
  active_renewals  INTEGER NOT NULL DEFAULT 0,
  total_users      INTEGER NOT NULL DEFAULT 0,
  total_departments INTEGER NOT NULL DEFAULT 0,
  updated_at       TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Seed usage row for MarsLab by counting live data
DO $$
DECLARE
  marslab_id UUID;
  r_count    INTEGER;
  u_count    INTEGER;
  d_count    INTEGER;
BEGIN
  SELECT id INTO marslab_id FROM marslab_schema.tenants WHERE slug = 'marslab';
  IF marslab_id IS NOT NULL THEN
    -- Count active (non-trashed) renewals
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'marslab_schema' AND table_name = 'renewals') THEN
      EXECUTE format('SELECT COUNT(*) FROM marslab_schema.renewals WHERE tenant_id = %L', marslab_id) INTO r_count;
    ELSE
      r_count := 0;
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'marslab_schema' AND table_name = 'users') THEN
      EXECUTE format('SELECT COUNT(*) FROM marslab_schema.users WHERE tenant_id = %L AND is_active = TRUE', marslab_id) INTO u_count;
    ELSE
      u_count := 0;
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'marslab_schema' AND table_name = 'departments') THEN
      EXECUTE format('SELECT COUNT(*) FROM marslab_schema.departments WHERE tenant_id = %L AND is_active = TRUE', marslab_id) INTO d_count;
    ELSE
      d_count := 0;
    END IF;

    INSERT INTO marslab_schema.tenant_usage (tenant_id, active_renewals, total_users, total_departments)
    VALUES (marslab_id, COALESCE(r_count, 0), COALESCE(u_count, 0), COALESCE(d_count, 0))
    ON CONFLICT (tenant_id) DO UPDATE SET
      active_renewals   = EXCLUDED.active_renewals,
      total_users       = EXCLUDED.total_users,
      total_departments = EXCLUDED.total_departments,
      updated_at        = CURRENT_TIMESTAMP;
  END IF;
END $$;

-- ─── 6. Stripe/Razorpay idempotency keys (for webhook dedup) ────────────────
CREATE TABLE IF NOT EXISTS platform.payment_events (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider     VARCHAR(30) NOT NULL DEFAULT 'razorpay',
  event_id     VARCHAR(200) NOT NULL,
  tenant_id    UUID,
  event_type   VARCHAR(100),
  payload      JSONB DEFAULT '{}'::jsonb,
  processed_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (provider, event_id)
);

-- ─── 7. Billing invoices (GST) ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS platform.billing_invoices (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL,
  invoice_number   VARCHAR(50) UNIQUE NOT NULL,  -- sequential per FY, e.g. INV-2526-0001
  fiscal_year      VARCHAR(10) NOT NULL,          -- '2025-26'
  seq_number       INTEGER NOT NULL,
  plan_name        VARCHAR(50),
  billing_cycle    VARCHAR(20),
  amount_excl_gst  NUMERIC(12,2) NOT NULL DEFAULT 0,
  gst_type         VARCHAR(10) DEFAULT 'IGST' CHECK (gst_type IN ('CGST_SGST','IGST')),
  cgst_rate        NUMERIC(5,2) DEFAULT 0,
  sgst_rate        NUMERIC(5,2) DEFAULT 0,
  igst_rate        NUMERIC(5,2) DEFAULT 18,
  gst_amount       NUMERIC(12,2) DEFAULT 0,
  total_amount     NUMERIC(12,2) NOT NULL DEFAULT 0,
  customer_gstin   VARCHAR(50),
  marslab_gstin    VARCHAR(50),
  sac_code         VARCHAR(20) DEFAULT '998314',  -- to be confirmed with accountant
  status           VARCHAR(20) DEFAULT 'draft' CHECK (status IN ('draft','sent','paid','void')),
  paid_at          TIMESTAMP WITH TIME ZONE,
  provider_payment_id VARCHAR(200),
  pdf_url          TEXT,
  created_at       TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_invoices_tenant ON platform.billing_invoices(tenant_id);
CREATE INDEX IF NOT EXISTS idx_invoices_fiscal  ON platform.billing_invoices(fiscal_year, seq_number);

-- ─── 8. Invoice sequence counter per fiscal year ────────────────────────────
CREATE TABLE IF NOT EXISTS platform.invoice_sequences (
  fiscal_year VARCHAR(10) PRIMARY KEY,
  last_seq    INTEGER NOT NULL DEFAULT 0
);
