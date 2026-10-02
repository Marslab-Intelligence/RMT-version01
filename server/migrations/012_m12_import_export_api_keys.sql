-- Migration 012: Milestone M12 — API Keys, Outbound Webhooks, WhatsApp & Import Templates
-- Creates tables for per-tenant API keys, outbound webhooks, deliveries, and import mapping templates

-- ─── 1. Tenant API Keys (PaaS Interface) ──────────────────────────────────
CREATE TABLE IF NOT EXISTS marslab_schema.tenant_api_keys (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES marslab_schema.tenants(id) ON DELETE CASCADE,
  name            VARCHAR(100) NOT NULL,
  key_prefix      VARCHAR(32) NOT NULL,       -- e.g. "rmt_live_a1b2..."
  key_hash        VARCHAR(64) UNIQUE NOT NULL, -- SHA-256 hash of the secret key
  scopes          TEXT[] NOT NULL DEFAULT ARRAY['renewals:read'],
  rate_limit_rpm  INTEGER DEFAULT 120,
  is_active       BOOLEAN DEFAULT TRUE,
  last_used_at    TIMESTAMP WITH TIME ZONE,
  expires_at      TIMESTAMP WITH TIME ZONE,
  created_by      VARCHAR(255),
  created_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_tenant_api_keys_hash ON marslab_schema.tenant_api_keys(key_hash);
CREATE INDEX IF NOT EXISTS idx_tenant_api_keys_tenant ON marslab_schema.tenant_api_keys(tenant_id);

-- ─── 2. Tenant Outbound Webhooks ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS marslab_schema.tenant_outbound_webhooks (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES marslab_schema.tenants(id) ON DELETE CASCADE,
  url             TEXT NOT NULL,
  secret_enc      TEXT NOT NULL,               -- AES-256-GCM encrypted HMAC secret
  events          TEXT[] NOT NULL,             -- e.g. ['renewal.created', 'payment.received']
  is_active       BOOLEAN DEFAULT TRUE,
  created_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_outbound_webhooks_tenant ON marslab_schema.tenant_outbound_webhooks(tenant_id);

-- ─── 3. Outbound Webhook Delivery Log ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS marslab_schema.outbound_webhook_deliveries (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES marslab_schema.tenants(id) ON DELETE CASCADE,
  webhook_id      UUID REFERENCES marslab_schema.tenant_outbound_webhooks(id) ON DELETE CASCADE,
  event           VARCHAR(100) NOT NULL,
  payload         JSONB NOT NULL,
  response_status INTEGER,
  response_body   TEXT,
  success         BOOLEAN DEFAULT FALSE,
  attempts        INTEGER DEFAULT 1,
  created_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_tenant ON marslab_schema.outbound_webhook_deliveries(tenant_id);

-- ─── 4. WhatsApp Configuration & Opt-out fields ───────────────────────────
ALTER TABLE marslab_schema.renewals
  ADD COLUMN IF NOT EXISTS whatsapp_opt_out BOOLEAN DEFAULT FALSE;

ALTER TABLE marslab_schema.tenants
  ADD COLUMN IF NOT EXISTS whatsapp_phone_id VARCHAR(100),
  ADD COLUMN IF NOT EXISTS whatsapp_token_enc TEXT;

-- ─── 5. Permissions for rmt_app ───────────────────────────────────────────
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rmt_app') THEN
    GRANT ALL ON marslab_schema.tenant_api_keys TO rmt_app;
    GRANT ALL ON marslab_schema.tenant_outbound_webhooks TO rmt_app;
    GRANT ALL ON marslab_schema.outbound_webhook_deliveries TO rmt_app;
  END IF;
END $$;
