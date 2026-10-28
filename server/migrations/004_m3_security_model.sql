-- ============================================================
-- Migration 004: Milestone M3 Full Security Model (Section 5)
-- Tables: user_mfa_factors, user_sessions, audit_logs, password_reset_tokens
-- Updates: users (consecutive_failed_logins, terms_accepted_at, terms_version)
-- Enforces: Row-Level Security on all new tenant tables
-- ============================================================

-- 1. Update users table with security fields
ALTER TABLE marslab_schema.users
  ADD COLUMN IF NOT EXISTS consecutive_failed_logins INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS terms_version VARCHAR(20) DEFAULT '1.0';

-- 2. User MFA Factors Table (Section 5.2)
CREATE TABLE IF NOT EXISTS marslab_schema.user_mfa_factors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES marslab_schema.tenants(id) ON DELETE CASCADE DEFAULT COALESCE(NULLIF(current_setting('app.tenant_id', true), '')::UUID, 'a1cec6b9-e5cc-407c-a7ef-b1ab1c2f3954'::UUID),
  user_id INTEGER NOT NULL REFERENCES marslab_schema.users(id) ON DELETE CASCADE,
  factor_type VARCHAR(20) NOT NULL DEFAULT 'totp',
  secret TEXT NOT NULL,
  backup_codes TEXT[] NOT NULL DEFAULT '{}',
  is_enrolled BOOLEAN NOT NULL DEFAULT FALSE,
  last_used_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_user_mfa_factor UNIQUE (user_id, factor_type)
);

CREATE INDEX IF NOT EXISTS idx_user_mfa_user_id ON marslab_schema.user_mfa_factors(user_id);
CREATE INDEX IF NOT EXISTS idx_user_mfa_tenant_id ON marslab_schema.user_mfa_factors(tenant_id);

-- 3. User Sessions Table (Section 5.3 Active Sessions & Sign-Out Devices)
CREATE TABLE IF NOT EXISTS marslab_schema.user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES marslab_schema.tenants(id) ON DELETE CASCADE DEFAULT COALESCE(NULLIF(current_setting('app.tenant_id', true), '')::UUID, 'a1cec6b9-e5cc-407c-a7ef-b1ab1c2f3954'::UUID),
  user_id INTEGER NOT NULL REFERENCES marslab_schema.users(id) ON DELETE CASCADE,
  session_token_hash VARCHAR(64) NOT NULL UNIQUE,
  user_agent TEXT,
  ip_address VARCHAR(45),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  last_active_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
  is_revoked BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id ON marslab_schema.user_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_user_sessions_tenant_id ON marslab_schema.user_sessions(tenant_id);
CREATE INDEX IF NOT EXISTS idx_user_sessions_token_hash ON marslab_schema.user_sessions(session_token_hash);

-- 4. Audit Logs Table (Section 5.5 Append-only per tenant)
CREATE TABLE IF NOT EXISTS marslab_schema.audit_logs (
  id BIGSERIAL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES marslab_schema.tenants(id) ON DELETE CASCADE DEFAULT COALESCE(NULLIF(current_setting('app.tenant_id', true), '')::UUID, 'a1cec6b9-e5cc-407c-a7ef-b1ab1c2f3954'::UUID),
  actor_id INTEGER REFERENCES marslab_schema.users(id) ON DELETE SET NULL,
  actor_role VARCHAR(50),
  action VARCHAR(100) NOT NULL,
  target_type VARCHAR(50),
  target_id VARCHAR(100),
  before_state JSONB,
  after_state JSONB,
  ip_address VARCHAR(45),
  user_agent TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant_id ON marslab_schema.audit_logs(tenant_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id ON marslab_schema.audit_logs(actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON marslab_schema.audit_logs(created_at);

-- 5. Password Reset Tokens Table (Section 5.4 15-min hashed token)
CREATE TABLE IF NOT EXISTS marslab_schema.password_reset_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES marslab_schema.tenants(id) ON DELETE CASCADE DEFAULT COALESCE(NULLIF(current_setting('app.tenant_id', true), '')::UUID, 'a1cec6b9-e5cc-407c-a7ef-b1ab1c2f3954'::UUID),
  user_id INTEGER NOT NULL REFERENCES marslab_schema.users(id) ON DELETE CASCADE,
  token_hash VARCHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
  used_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_pwd_reset_tokens_hash ON marslab_schema.password_reset_tokens(token_hash);
CREATE INDEX IF NOT EXISTS idx_pwd_reset_tokens_tenant ON marslab_schema.password_reset_tokens(tenant_id);

-- 6. Apply Row Level Security to New Security Tables
DO $$
DECLARE
  t TEXT;
BEGIN
  FOR t IN SELECT unnest(ARRAY['user_mfa_factors', 'user_sessions', 'audit_logs', 'password_reset_tokens'])
  LOOP
    EXECUTE format('ALTER TABLE marslab_schema.%I ENABLE ROW LEVEL SECURITY;', t);
    EXECUTE format('ALTER TABLE marslab_schema.%I FORCE ROW LEVEL SECURITY;', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON marslab_schema.%I;', t);
    EXECUTE format('
      CREATE POLICY tenant_isolation_policy ON marslab_schema.%I
      FOR ALL
      USING (
        current_setting(''app.bypass_rls'', true) = ''on''
        OR tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::UUID
      )
      WITH CHECK (
        current_setting(''app.bypass_rls'', true) = ''on''
        OR tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::UUID
      );
    ', t);
  END LOOP;
END $$;

-- 7. Grant access on new tables to rmt_app
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rmt_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON marslab_schema.user_mfa_factors TO rmt_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON marslab_schema.user_sessions TO rmt_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON marslab_schema.audit_logs TO rmt_app;
    GRANT USAGE, SELECT ON SEQUENCE marslab_schema.audit_logs_id_seq TO rmt_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON marslab_schema.password_reset_tokens TO rmt_app;
  END IF;
END $$;

