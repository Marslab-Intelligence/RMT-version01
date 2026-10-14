-- ============================================================
-- Migration 006: Milestone M5 Reminder Timeline, Dispatch Log,
-- Custom Sender, Email Queue, Notice Alerts & Opt-Out
-- ============================================================

-- 1. Ensure cycle_key and notice_days on renewals table
ALTER TABLE renewals
  ADD COLUMN IF NOT EXISTS cycle_key VARCHAR(64),
  ADD COLUMN IF NOT EXISTS notice_days INTEGER DEFAULT 30;

-- Backfill cycle_key for renewals with renewal_date
UPDATE renewals
SET cycle_key = 'cycle_' || split_part(renewal_date::text, 'T', 1)
WHERE cycle_key IS NULL AND renewal_date IS NOT NULL;

-- 2. Enhanced reminder_dispatch_log table
CREATE TABLE IF NOT EXISTS reminder_dispatch_log (
  id SERIAL PRIMARY KEY,
  tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
  renewal_id INTEGER NOT NULL REFERENCES renewals(id) ON DELETE CASCADE,
  cycle_key VARCHAR(64) NOT NULL,
  step_id VARCHAR(64) NOT NULL,
  channel VARCHAR(32) NOT NULL DEFAULT 'email',
  recipient VARCHAR(255),
  status VARCHAR(32) NOT NULL DEFAULT 'claimed',
  error_message TEXT,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (renewal_id, cycle_key, step_id, channel)
);

ALTER TABLE reminder_dispatch_log
  ADD COLUMN IF NOT EXISTS recipient VARCHAR(255),
  ADD COLUMN IF NOT EXISTS status VARCHAR(32) DEFAULT 'claimed',
  ADD COLUMN IF NOT EXISTS error_message TEXT,
  ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX IF NOT EXISTS idx_reminder_dispatch_renewal_cycle ON reminder_dispatch_log(renewal_id, cycle_key);
CREATE INDEX IF NOT EXISTS idx_reminder_dispatch_tenant_status ON reminder_dispatch_log(tenant_id, status);

-- Backfill historical day_N_sent / sales_N_sent flags to reminder_dispatch_log
DO $$
BEGIN
  -- client_30
  INSERT INTO reminder_dispatch_log (tenant_id, renewal_id, cycle_key, step_id, channel, status, sent_at)
  SELECT tenant_id, id, COALESCE(cycle_key, 'cycle_' || split_part(renewal_date::text, 'T', 1)), 'client_30', 'email', 'sent', CURRENT_TIMESTAMP
  FROM renewals WHERE day_30_sent = 'Yes'
  ON CONFLICT (renewal_id, cycle_key, step_id, channel) DO NOTHING;

  -- client_20
  INSERT INTO reminder_dispatch_log (tenant_id, renewal_id, cycle_key, step_id, channel, status, sent_at)
  SELECT tenant_id, id, COALESCE(cycle_key, 'cycle_' || split_part(renewal_date::text, 'T', 1)), 'client_20', 'email', 'sent', CURRENT_TIMESTAMP
  FROM renewals WHERE day_20_sent = 'Yes'
  ON CONFLICT (renewal_id, cycle_key, step_id, channel) DO NOTHING;

  -- client_15
  INSERT INTO reminder_dispatch_log (tenant_id, renewal_id, cycle_key, step_id, channel, status, sent_at)
  SELECT tenant_id, id, COALESCE(cycle_key, 'cycle_' || split_part(renewal_date::text, 'T', 1)), 'client_15', 'email', 'sent', CURRENT_TIMESTAMP
  FROM renewals WHERE day_15_sent = 'Yes'
  ON CONFLICT (renewal_id, cycle_key, step_id, channel) DO NOTHING;

  -- client_10
  INSERT INTO reminder_dispatch_log (tenant_id, renewal_id, cycle_key, step_id, channel, status, sent_at)
  SELECT tenant_id, id, COALESCE(cycle_key, 'cycle_' || split_part(renewal_date::text, 'T', 1)), 'client_10', 'email', 'sent', CURRENT_TIMESTAMP
  FROM renewals WHERE day_10_sent = 'Yes'
  ON CONFLICT (renewal_id, cycle_key, step_id, channel) DO NOTHING;

  -- client_5
  INSERT INTO reminder_dispatch_log (tenant_id, renewal_id, cycle_key, step_id, channel, status, sent_at)
  SELECT tenant_id, id, COALESCE(cycle_key, 'cycle_' || split_part(renewal_date::text, 'T', 1)), 'client_5', 'email', 'sent', CURRENT_TIMESTAMP
  FROM renewals WHERE day_5_sent = 'Yes'
  ON CONFLICT (renewal_id, cycle_key, step_id, channel) DO NOTHING;

  -- client_3
  INSERT INTO reminder_dispatch_log (tenant_id, renewal_id, cycle_key, step_id, channel, status, sent_at)
  SELECT tenant_id, id, COALESCE(cycle_key, 'cycle_' || split_part(renewal_date::text, 'T', 1)), 'client_3', 'email', 'sent', CURRENT_TIMESTAMP
  FROM renewals WHERE day_3_sent = 'Yes'
  ON CONFLICT (renewal_id, cycle_key, step_id, channel) DO NOTHING;

  -- client_0
  INSERT INTO reminder_dispatch_log (tenant_id, renewal_id, cycle_key, step_id, channel, status, sent_at)
  SELECT tenant_id, id, COALESCE(cycle_key, 'cycle_' || split_part(renewal_date::text, 'T', 1)), 'client_0', 'email', 'sent', CURRENT_TIMESTAMP
  FROM renewals WHERE day_0_sent = 'Yes'
  ON CONFLICT (renewal_id, cycle_key, step_id, channel) DO NOTHING;

  -- sales_15
  INSERT INTO reminder_dispatch_log (tenant_id, renewal_id, cycle_key, step_id, channel, status, sent_at)
  SELECT tenant_id, id, COALESCE(cycle_key, 'cycle_' || split_part(renewal_date::text, 'T', 1)), 'sales_special_15', 'email', 'sent', CURRENT_TIMESTAMP
  FROM renewals WHERE sales_15_sent = 'Yes'
  ON CONFLICT (renewal_id, cycle_key, step_id, channel) DO NOTHING;

  -- sales_5
  INSERT INTO reminder_dispatch_log (tenant_id, renewal_id, cycle_key, step_id, channel, status, sent_at)
  SELECT tenant_id, id, COALESCE(cycle_key, 'cycle_' || split_part(renewal_date::text, 'T', 1)), 'sales_special_5', 'email', 'sent', CURRENT_TIMESTAMP
  FROM renewals WHERE sales_5_sent = 'Yes'
  ON CONFLICT (renewal_id, cycle_key, step_id, channel) DO NOTHING;
END $$;

-- 3. reminder_timelines table (Section 8.1)
CREATE TABLE IF NOT EXISTS reminder_timelines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  scope_type VARCHAR(32) NOT NULL DEFAULT 'tenant',
  scope_id VARCHAR(64) DEFAULT NULL,
  steps JSONB NOT NULL DEFAULT '[
    {"id": "client_30", "days_before": 30, "channels": ["email"], "recipients": ["client"], "template": "standard_30"},
    {"id": "client_20", "days_before": 20, "channels": ["email"], "recipients": ["client"], "template": "standard_20"},
    {"id": "sales_15", "days_before": 15, "channels": ["email"], "recipients": ["owner", "dept_admin"], "template": "sales_15"},
    {"id": "client_15", "days_before": 15, "channels": ["email"], "recipients": ["client"], "template": "standard_15"},
    {"id": "client_10", "days_before": 10, "channels": ["email"], "recipients": ["client"], "template": "standard_10"},
    {"id": "sales_5", "days_before": 5, "channels": ["email"], "recipients": ["owner", "dept_admin"], "template": "sales_5"},
    {"id": "client_5", "days_before": 5, "channels": ["email"], "recipients": ["client"], "template": "standard_5"},
    {"id": "client_3", "days_before": 3, "channels": ["email"], "recipients": ["client"], "template": "standard_3"},
    {"id": "client_0", "days_before": 0, "channels": ["email"], "recipients": ["client"], "template": "standard_0"}
  ]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_reminder_timelines_scope ON reminder_timelines(tenant_id, scope_type, scope_id);

-- 4. tenant_email_configs table (Section 8.11, D-14)
CREATE TABLE IF NOT EXISTS tenant_email_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
  sender_name VARCHAR(255),
  sender_email VARCHAR(255),
  reply_to_mode VARCHAR(64) DEFAULT 'owner',
  smtp_host VARCHAR(255),
  smtp_port INTEGER DEFAULT 587,
  smtp_user VARCHAR(255),
  smtp_pass_encrypted TEXT,
  smtp_secure BOOLEAN DEFAULT FALSE,
  is_verified BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

-- 5. email_queue table (Section 8.11)
CREATE TABLE IF NOT EXISTS email_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  renewal_id INTEGER,
  recipient_email VARCHAR(255) NOT NULL,
  recipient_type VARCHAR(64) DEFAULT 'client',
  subject VARCHAR(255) NOT NULL,
  html_body TEXT NOT NULL,
  from_address VARCHAR(255),
  reply_to VARCHAR(255),
  cc_address VARCHAR(255),
  status VARCHAR(32) NOT NULL DEFAULT 'queued',
  attempts INTEGER DEFAULT 0,
  max_attempts INTEGER DEFAULT 3,
  last_error TEXT,
  next_retry_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_email_queue_status_retry ON email_queue(status, next_retry_at);

-- 6. Add First-Day Safety tracking columns to tenants
ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS test_send_completed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS dry_run_completed_at TIMESTAMPTZ;

-- 7. Configure RLS Policies for new M5 tables
ALTER TABLE reminder_timelines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON reminder_timelines;
CREATE POLICY tenant_isolation_policy ON reminder_timelines
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE tenant_email_configs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON tenant_email_configs;
CREATE POLICY tenant_isolation_policy ON tenant_email_configs
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

ALTER TABLE email_queue ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON email_queue;
CREATE POLICY tenant_isolation_policy ON email_queue
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

-- Grant privileges to rmt_app role
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'rmt_app') THEN
    GRANT ALL ON reminder_timelines, tenant_email_configs, email_queue TO rmt_app;
  END IF;
END $$;
