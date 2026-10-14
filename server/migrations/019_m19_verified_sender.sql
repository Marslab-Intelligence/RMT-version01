-- M19: Outbound sender must be proven (OTP) before any mail is sent from it.
-- Custom SMTP relays are retired: all mail goes through the platform SMTP, From = the verified address.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'tenant_email_configs' AND column_name = 'sender_verified_at'
  ) THEN
    ALTER TABLE tenant_email_configs
      ADD COLUMN sender_verified_at TIMESTAMP,
      ADD COLUMN pending_sender_email VARCHAR(255),
      ADD COLUMN otp_hash VARCHAR(128),
      ADD COLUMN otp_expires_at TIMESTAMP,
      ADD COLUMN otp_attempts INTEGER DEFAULT 0,
      ADD COLUMN otp_last_sent_at TIMESTAMP;

    -- One-time: previously saved addresses were never proven, so they must be re-verified.
    UPDATE tenant_email_configs
       SET pending_sender_email = sender_email, sender_email = NULL
     WHERE sender_email IS NOT NULL AND sender_email <> '';

    -- Retire per-tenant SMTP relay credentials.
    UPDATE tenant_email_configs
       SET smtp_host = NULL, smtp_user = NULL, smtp_pass_encrypted = NULL, smtp_secure = FALSE, is_verified = FALSE;
  END IF;
END $$;
