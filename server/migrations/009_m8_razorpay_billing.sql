-- Migration 009: Milestone M8 — Razorpay Subscriptions, Billing Page, GST Invoices, Webhooks
-- Extends platform.tenant_subscriptions, platform.billing_invoices, and creates platform.payment_reminders_log

-- ─── 1. Subscription extensions for scheduled downgrades and payment methods ─
ALTER TABLE platform.tenant_subscriptions
  ADD COLUMN IF NOT EXISTS scheduled_plan_id UUID REFERENCES platform.plans(id),
  ADD COLUMN IF NOT EXISTS scheduled_billing_cycle VARCHAR(20),
  ADD COLUMN IF NOT EXISTS downgrade_effective_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS payment_method_type VARCHAR(50) DEFAULT 'card';

-- ─── 2. Invoice extensions for compliant GST tax invoice rendering ─────────
ALTER TABLE platform.billing_invoices
  ADD COLUMN IF NOT EXISTS customer_name VARCHAR(255),
  ADD COLUMN IF NOT EXISTS customer_address TEXT,
  ADD COLUMN IF NOT EXISTS customer_state_code VARCHAR(10),
  ADD COLUMN IF NOT EXISTS currency VARCHAR(10) DEFAULT 'INR',
  ADD COLUMN IF NOT EXISTS line_items JSONB DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS notes TEXT;

-- ─── 3. Payment reminders log (yearly 30/15/7/3/0, monthly 7/3/0, failed) ────
CREATE TABLE IF NOT EXISTS platform.payment_reminders_log (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           UUID NOT NULL,
  reminder_type       VARCHAR(50) NOT NULL, -- 'yearly_30', 'yearly_15', 'yearly_7', 'yearly_3', 'yearly_0', 'monthly_7', 'monthly_3', 'monthly_0', 'payment_failed'
  period_end_date     DATE NOT NULL,
  recipient_email     VARCHAR(255) NOT NULL,
  dispatched_at       TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id, reminder_type, period_end_date)
);

CREATE INDEX IF NOT EXISTS idx_payment_reminders_tenant ON platform.payment_reminders_log(tenant_id);
CREATE INDEX IF NOT EXISTS idx_payment_reminders_lookup ON platform.payment_reminders_log(tenant_id, reminder_type, period_end_date);

-- ─── 4. Actor ID flexibility & Fiscal Year width ─────────────────────────────
ALTER TABLE platform.subscription_events
  ALTER COLUMN actor_id TYPE VARCHAR(255) USING actor_id::text;

ALTER TABLE platform.invoice_sequences
  ALTER COLUMN fiscal_year TYPE VARCHAR(20);

ALTER TABLE platform.billing_invoices
  ALTER COLUMN fiscal_year TYPE VARCHAR(20);

-- ─── 5. Grant access on platform schema to rmt_app role ─────────────────────
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'rmt_app') THEN
    GRANT USAGE ON SCHEMA platform TO rmt_app;
    GRANT SELECT ON platform.plans TO rmt_app;
    GRANT SELECT, INSERT, UPDATE ON platform.tenant_subscriptions TO rmt_app;
    GRANT SELECT, INSERT, UPDATE ON platform.billing_invoices TO rmt_app;
    GRANT SELECT, INSERT, UPDATE ON platform.invoice_sequences TO rmt_app;
    GRANT SELECT, INSERT, UPDATE ON platform.payment_events TO rmt_app;
    GRANT SELECT, INSERT, UPDATE ON platform.payment_reminders_log TO rmt_app;
    GRANT SELECT, INSERT ON platform.subscription_events TO rmt_app;
  END IF;
END $$;

