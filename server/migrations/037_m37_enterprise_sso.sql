-- M37: enterprise sign-in — OIDC, SAML 2.0 and LDAP / Active Directory per tenant, with just-in-time provisioning.
CREATE TABLE IF NOT EXISTS marslab_schema.sso_providers (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL,
  type          VARCHAR(8) NOT NULL CHECK (type IN ('oidc','saml','ldap')),
  name          VARCHAR(60) NOT NULL,
  enabled       BOOLEAN NOT NULL DEFAULT FALSE,
  domains       TEXT[] NOT NULL DEFAULT '{}',
  jit           BOOLEAN NOT NULL DEFAULT TRUE,
  default_role  VARCHAR(12) NOT NULL DEFAULT 'user' CHECK (default_role IN ('user','dept_admin')),
  default_department_id INTEGER,
  role_map      JSONB NOT NULL DEFAULT '{}'::jsonb,
  config        JSONB NOT NULL DEFAULT '{}'::jsonb,
  secret_enc    TEXT,
  last_tested_at TIMESTAMP,
  last_error    TEXT,
  created_by    INTEGER,
  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (tenant_id, name)
);

CREATE TABLE IF NOT EXISTS marslab_schema.sso_identities (
  tenant_id   UUID NOT NULL,
  provider_id UUID NOT NULL REFERENCES marslab_schema.sso_providers(id) ON DELETE CASCADE,
  subject     VARCHAR(255) NOT NULL,
  user_id     INTEGER NOT NULL,
  linked_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  last_login_at TIMESTAMP,
  PRIMARY KEY (provider_id, subject)
);
CREATE INDEX IF NOT EXISTS idx_sso_identities_user ON marslab_schema.sso_identities(user_id);

CREATE TABLE IF NOT EXISTS marslab_schema.sso_states (
  state       VARCHAR(80) PRIMARY KEY,
  tenant_id   UUID NOT NULL,
  provider_id UUID NOT NULL,
  nonce       VARCHAR(80),
  verifier    VARCHAR(120),
  binding     VARCHAR(80),
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS marslab_schema.sso_tickets (
  ticket_hash VARCHAR(64) PRIMARY KEY,
  tenant_id   UUID NOT NULL,
  user_id     INTEGER NOT NULL,
  provider_id UUID NOT NULL,
  method      VARCHAR(8) NOT NULL,
  expires_at  TIMESTAMP NOT NULL,
  used        BOOLEAN NOT NULL DEFAULT FALSE
);

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['sso_providers','sso_identities','sso_states','sso_tickets'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rmt_app') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON marslab_schema.%I TO rmt_app', t);
    END IF;
    EXECUTE format('ALTER TABLE marslab_schema.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON marslab_schema.%I', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation_policy ON marslab_schema.%I
      USING (current_setting('app.bypass_rls', true) = 'on' OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
  END LOOP;
END $$;
