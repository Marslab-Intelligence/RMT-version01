-- Per-user Remi presentation preferences, separate from the user's account profile.
CREATE TABLE IF NOT EXISTS marslab_schema.remi_profiles (
  tenant_id    UUID NOT NULL,
  user_id      INTEGER NOT NULL REFERENCES marslab_schema.users(id) ON DELETE CASCADE,
  display_name VARCHAR(40) NOT NULL,
  time_zone    VARCHAR(64),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, user_id)
);

ALTER TABLE marslab_schema.remi_profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_policy ON marslab_schema.remi_profiles;
CREATE POLICY tenant_isolation_policy ON marslab_schema.remi_profiles
  USING (current_setting('app.bypass_rls', true) = 'on'
    OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on'
    OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
