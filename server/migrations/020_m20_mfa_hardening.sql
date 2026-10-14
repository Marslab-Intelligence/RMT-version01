-- M20: Authenticator-app (TOTP) login hardening.
--  * replay protection by time-step, per-account lockout on wrong codes
--  * Master Admin factor state (same flow as tenant users)
--  * "remember this device" records (hashed tokens only)
ALTER TABLE marslab_schema.user_mfa_factors
  ADD COLUMN IF NOT EXISTS last_used_step BIGINT,
  ADD COLUMN IF NOT EXISTS failed_attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS locked_until TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS enrolled_at TIMESTAMP WITH TIME ZONE;

UPDATE marslab_schema.user_mfa_factors
   SET enrolled_at = COALESCE(last_used_at, updated_at)
 WHERE is_enrolled = TRUE AND enrolled_at IS NULL;

ALTER TABLE platform.master_admins
  ADD COLUMN IF NOT EXISTS totp_pending_secret TEXT,
  ADD COLUMN IF NOT EXISTS totp_last_step BIGINT,
  ADD COLUMN IF NOT EXISTS totp_failed INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS totp_locked_until TIMESTAMP WITH TIME ZONE;

DROP TABLE IF EXISTS platform.mfa_trusted_devices;
CREATE TABLE IF NOT EXISTS marslab_schema.mfa_trusted_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_type VARCHAR(10) NOT NULL,            -- 'user' | 'master'
  subject_id TEXT NOT NULL,
  token_hash VARCHAR(128) NOT NULL UNIQUE,
  user_agent TEXT,
  ip_address TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  last_used_at TIMESTAMP WITH TIME ZONE,
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mfa_trusted_subject ON marslab_schema.mfa_trusted_devices(subject_type, subject_id);
