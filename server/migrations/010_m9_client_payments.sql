-- Migration 010: Milestone M9 — Client Payments, Unified Payment State, Portal & E-Approval
-- Retires parallel payment_status, creates tenant_payment_configs, client_portal_tokens, and e_signatures

-- ─── 1. Unify payment_state on renewals ─────────────────────────────────────
-- Ensure payment_state has all valid statuses
ALTER TABLE marslab_schema.renewals
  ADD COLUMN IF NOT EXISTS payment_state VARCHAR(30) DEFAULT 'unpaid'
  CHECK (payment_state IN ('unpaid', 'partially_paid', 'paid', 'overdue', 'unknown'));

ALTER TABLE marslab_schema.renewals
  ADD COLUMN IF NOT EXISTS quotation_confirmation VARCHAR(50) DEFAULT 'pending';

-- Backfill payment_state from legacy payment_status if present
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'marslab_schema' AND table_name = 'renewals' AND column_name = 'payment_status') THEN
    UPDATE marslab_schema.renewals
    SET payment_state = CASE
      WHEN payment_status ILIKE 'yes' THEN 'paid'
      WHEN payment_status ILIKE 'paid' THEN 'paid'
      WHEN payment_status ILIKE 'no' THEN 'unpaid'
      ELSE 'unpaid'
    END
    WHERE payment_state IS NULL OR payment_state = 'unknown';
  END IF;
END $$;

-- ─── 2. Per-tenant payment provider credentials ─────────────────────────────
CREATE TABLE IF NOT EXISTS marslab_schema.tenant_payment_configs (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           UUID NOT NULL REFERENCES marslab_schema.tenants(id) ON DELETE CASCADE,
  provider            VARCHAR(50) NOT NULL DEFAULT 'razorpay',
  key_id_enc          TEXT,               -- AES-256-GCM encrypted
  key_secret_enc      TEXT,               -- AES-256-GCM encrypted
  webhook_secret_enc  TEXT,               -- AES-256-GCM encrypted
  zoho_webhook_secret TEXT,               -- per-tenant Zoho Books webhook secret
  is_active           BOOLEAN DEFAULT FALSE,
  test_mode           BOOLEAN DEFAULT TRUE,
  overdue_timeline    JSONB DEFAULT '{"steps": [1, 7, 15]}'::jsonb,
  created_at          TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at          TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id, provider)
);

-- ─── 3. Client portal access tokens (magic links) ───────────────────────────
CREATE TABLE IF NOT EXISTS marslab_schema.client_portal_tokens (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES marslab_schema.tenants(id) ON DELETE CASCADE,
  client_id   VARCHAR(255) NOT NULL,      -- links to client name or client identifier
  token_hash  VARCHAR(64) UNIQUE NOT NULL, -- SHA-256 hash of one-time magic token
  email       VARCHAR(255) NOT NULL,
  expires_at  TIMESTAMP WITH TIME ZONE NOT NULL,
  used_at     TIMESTAMP WITH TIME ZONE,
  created_at  TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_portal_tokens_hash ON marslab_schema.client_portal_tokens(token_hash);

-- ─── 4. E-Approval signatures & audit certificates ──────────────────────────
CREATE TABLE IF NOT EXISTS marslab_schema.e_signatures (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id             UUID NOT NULL REFERENCES marslab_schema.tenants(id) ON DELETE CASCADE,
  renewal_id            INTEGER REFERENCES marslab_schema.renewals(id) ON DELETE SET NULL,
  quotation_id          VARCHAR(255),
  document_hash         VARCHAR(64) NOT NULL, -- SHA-256 of approved quote / contract
  signer_name           VARCHAR(255) NOT NULL,
  signer_email          VARCHAR(255) NOT NULL,
  consent_text          TEXT NOT NULL,
  ip_address            INET,
  user_agent            TEXT,
  signed_at             TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  certificate_data      JSONB DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_e_signatures_tenant ON marslab_schema.e_signatures(tenant_id);
CREATE INDEX IF NOT EXISTS idx_e_signatures_renewal ON marslab_schema.e_signatures(renewal_id);

-- ─── 5. Grants for rmt_app ──────────────────────────────────────────────────
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'rmt_app') THEN
    GRANT ALL ON marslab_schema.tenant_payment_configs TO rmt_app;
    GRANT ALL ON marslab_schema.client_portal_tokens TO rmt_app;
    GRANT ALL ON marslab_schema.e_signatures TO rmt_app;
  END IF;
END $$;
