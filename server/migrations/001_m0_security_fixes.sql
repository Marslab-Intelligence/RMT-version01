-- Migration 001: M0 Security Fixes (D-03 User Invites, D-06 Account Lockout)
-- Idempotent schema additions for single-tenant hardening

ALTER TABLE users ADD COLUMN IF NOT EXISTS invitation_token_hash VARCHAR(64);
ALTER TABLE users ADD COLUMN IF NOT EXISTS invitation_expires_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_attempts INT DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_users_invitation_token_hash ON users(invitation_token_hash) WHERE invitation_token_hash IS NOT NULL;
