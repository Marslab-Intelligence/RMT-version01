-- Migration 008: Milestone M7 — Master Admin Control Plane
-- Creates platform.master_admins, sessions, audit logs, demo workspaces.
-- The DB role 'rmt_platform' can only access platform.* tables — never tenant data.
-- Application-level enforced: all /api/platform/* routes only query platform schema.

-- ─── 1. Master Admins ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS platform.master_admins (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email             VARCHAR(255) UNIQUE NOT NULL,
  username          VARCHAR(100) UNIQUE NOT NULL,
  password_hash     TEXT NOT NULL,                -- Argon2id
  full_name         VARCHAR(255) NOT NULL,
  totp_secret       TEXT,                          -- encrypted at rest (AES-256-GCM)
  totp_enabled      BOOLEAN DEFAULT FALSE,
  totp_verified_at  TIMESTAMP WITH TIME ZONE,
  backup_codes      TEXT[],                        -- hashed backup codes (10 per spec)
  ip_allowlist      INET[],                        -- optional; empty = any IP
  is_active         BOOLEAN DEFAULT TRUE,
  failed_logins     INTEGER DEFAULT 0,
  locked_until      TIMESTAMP WITH TIME ZONE,
  last_login_at     TIMESTAMP WITH TIME ZONE,
  last_login_ip     INET,
  created_at        TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- ─── 2. Master Admin Sessions (4-hour, rotated) ──────────────────────────────
CREATE TABLE IF NOT EXISTS platform.master_admin_sessions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id      UUID NOT NULL REFERENCES platform.master_admins(id) ON DELETE CASCADE,
  token_hash    TEXT NOT NULL UNIQUE,              -- SHA-256 of the bearer token
  ip_address    INET,
  user_agent    TEXT,
  expires_at    TIMESTAMP WITH TIME ZONE NOT NULL,
  last_used_at  TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  revoked       BOOLEAN DEFAULT FALSE,
  revoked_at    TIMESTAMP WITH TIME ZONE,
  created_at    TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_master_sessions_admin ON platform.master_admin_sessions(admin_id);
CREATE INDEX IF NOT EXISTS idx_master_sessions_expires ON platform.master_admin_sessions(expires_at);

-- ─── 3. Platform Audit Logs ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS platform.master_audit_logs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id    UUID REFERENCES platform.master_admins(id) ON DELETE SET NULL,
  admin_email VARCHAR(255),
  action      VARCHAR(100) NOT NULL,  -- 'tenant.created', 'tenant.suspended', 'plan.changed', etc.
  target_type VARCHAR(50),            -- 'tenant', 'subscription', 'master_admin', 'demo'
  target_id   UUID,
  before_data JSONB,
  after_data  JSONB,
  ip_address  INET,
  user_agent  TEXT,
  note        TEXT,
  created_at  TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_master_audit_action   ON platform.master_audit_logs(action);
CREATE INDEX IF NOT EXISTS idx_master_audit_target   ON platform.master_audit_logs(target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_master_audit_created  ON platform.master_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_master_audit_admin    ON platform.master_audit_logs(admin_id);

-- ─── 4. Internal Notes (per tenant, by master admin) ─────────────────────────
CREATE TABLE IF NOT EXISTS platform.tenant_notes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL,
  admin_id    UUID REFERENCES platform.master_admins(id) ON DELETE SET NULL,
  admin_email VARCHAR(255),
  note        TEXT NOT NULL,
  created_at  TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_tenant_notes_tenant ON platform.tenant_notes(tenant_id);

-- ─── 5. Private Deployment Licences ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS platform.deployment_licences (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL,
  licence_key    TEXT NOT NULL UNIQUE,          -- signed JWT or encrypted blob
  issued_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  expires_at     TIMESTAMP WITH TIME ZONE,
  revoked        BOOLEAN DEFAULT FALSE,
  revoked_at     TIMESTAMP WITH TIME ZONE,
  revoked_by     UUID REFERENCES platform.master_admins(id) ON DELETE SET NULL,
  max_seats      INTEGER,
  issued_by      UUID REFERENCES platform.master_admins(id) ON DELETE SET NULL,
  notes          TEXT
);

CREATE INDEX IF NOT EXISTS idx_licences_tenant ON platform.deployment_licences(tenant_id);

-- ─── 6. Demo Workspaces ───────────────────────────────────────────────────────
-- Throw-away tenants for sales demos; auto-deleted after 24 hours.
CREATE TABLE IF NOT EXISTS platform.demo_workspaces (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL UNIQUE,            -- references marslab_schema.tenants
  created_by    UUID REFERENCES platform.master_admins(id) ON DELETE SET NULL,
  expires_at    TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT (CURRENT_TIMESTAMP + INTERVAL '24 hours'),
  deleted_at    TIMESTAMP WITH TIME ZONE,
  credentials   JSONB DEFAULT '[]'::jsonb,       -- [{role, username, password_plain (shown once)}]
  label         VARCHAR(200),
  created_at    TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_demo_expires ON platform.demo_workspaces(expires_at);

-- ─── 7. Subscription renewal email templates (per spec 7) ─────────────────────
CREATE TABLE IF NOT EXISTS platform.email_templates (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        VARCHAR(100) UNIQUE NOT NULL,       -- 'welcome', 'trial_expiring', 'past_due', etc.
  subject     TEXT NOT NULL,
  body_html   TEXT NOT NULL,
  variables   JSONB DEFAULT '[]'::jsonb,          -- list of variable names used in template
  is_active   BOOLEAN DEFAULT TRUE,
  updated_at  TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Seed default platform email templates
INSERT INTO platform.email_templates (name, subject, body_html, variables)
VALUES
  ('welcome',
   'Welcome to RMT — Your account is ready',
   '<h2>Welcome to RMT!</h2><p>Hello {{super_admin_name}},</p><p>Your RMT workspace <strong>{{company_name}}</strong> is ready. Your 7-day free trial starts now.</p><p>Login at: <a href="{{login_url}}">{{login_url}}</a></p><p>Username: <strong>{{username}}</strong><br/>Temporary password: <strong>{{temp_password}}</strong></p><p>You will be asked to change your password on first login.</p>',
   ''["super_admin_name","company_name","login_url","username","temp_password"]''::jsonb),

  ('trial_expiring',
   'Your RMT trial expires in {{days_left}} day(s)',
   '<h2>Your trial is expiring soon</h2><p>Hello {{super_admin_name}},</p><p>Your RMT trial for <strong>{{company_name}}</strong> expires in <strong>{{days_left}} day(s)</strong>.</p><p>Upgrade now to keep your data and continue using RMT without interruption.</p><p><a href="{{billing_url}}">Upgrade now</a></p>',
   ''["super_admin_name","company_name","days_left","billing_url"]''::jsonb),

  ('trial_expired',
   'Your RMT trial has ended',
   '<h2>Trial ended</h2><p>Hello {{super_admin_name}},</p><p>Your trial for <strong>{{company_name}}</strong> has ended. Your data is safe. Please subscribe to continue.</p><p><a href="{{billing_url}}">Choose a plan</a></p>',
   ''["super_admin_name","company_name","billing_url"]''::jsonb),

  ('past_due',
   'Action required: Payment failed for {{company_name}}',
   '<h2>Payment required</h2><p>Hello {{super_admin_name}},</p><p>We could not process your payment for RMT (<strong>{{company_name}}</strong>). Please update your payment method to restore full access.</p><p><a href="{{billing_url}}">Update payment</a></p>',
   ''["super_admin_name","company_name","billing_url"]''::jsonb)
ON CONFLICT (name) DO UPDATE SET
  subject    = EXCLUDED.subject,
  body_html  = EXCLUDED.body_html,
  variables  = EXCLUDED.variables,
  updated_at = CURRENT_TIMESTAMP;

-- ─── 8. Seed first master admin (from env vars, idempotent) ──────────────────
-- The actual password and TOTP secret are set via the bootstrap CLI or env var.
-- We store a placeholder here; the real hash is set by the server on first start
-- if PLATFORM_ADMIN_EMAIL and PLATFORM_ADMIN_PASSWORD_HASH are configured.
DO $$
BEGIN
  IF current_setting('app.platform_admin_email', true) <> '' THEN
    INSERT INTO platform.master_admins (email, username, password_hash, full_name, is_active)
    VALUES (
      current_setting('app.platform_admin_email', true),
      'marslab_admin',
      current_setting('app.platform_admin_password_hash', true),
      'MarsLab Administrator',
      TRUE
    )
    ON CONFLICT (email) DO NOTHING;
  END IF;
END $$;
