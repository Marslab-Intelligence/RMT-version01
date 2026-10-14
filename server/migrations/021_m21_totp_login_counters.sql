-- M21: sign in / reset password with the authenticator code alone.
-- Separate failure counters so guessing codes on that path cannot lock a user out of the normal password + code login.
ALTER TABLE marslab_schema.user_mfa_factors
  ADD COLUMN IF NOT EXISTS login_failed_attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS login_locked_until TIMESTAMP WITH TIME ZONE;
