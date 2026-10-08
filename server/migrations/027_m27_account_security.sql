-- M27: verified e-mail change requests (code sent to the NEW address).
CREATE TABLE IF NOT EXISTS marslab_schema.email_change_requests (
  id          BIGSERIAL PRIMARY KEY,
  tenant_id   UUID NOT NULL,
  user_id     INTEGER NOT NULL REFERENCES marslab_schema.users(id) ON DELETE CASCADE,
  new_email   VARCHAR(255) NOT NULL,
  code_hash   VARCHAR(64) NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0,
  expires_at  TIMESTAMP WITH TIME ZONE NOT NULL,
  created_at  TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_email_change_user ON marslab_schema.email_change_requests(user_id);
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rmt_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON marslab_schema.email_change_requests TO rmt_app;
    GRANT USAGE, SELECT ON SEQUENCE marslab_schema.email_change_requests_id_seq TO rmt_app;
  END IF;
END $$;
ALTER TABLE marslab_schema.email_change_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON marslab_schema.email_change_requests;
CREATE POLICY tenant_isolation_policy ON marslab_schema.email_change_requests
  USING (current_setting('app.bypass_rls', true) = 'on' OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
