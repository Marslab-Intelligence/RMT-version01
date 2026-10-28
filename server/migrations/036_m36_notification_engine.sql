-- M36: multi-channel notification engine — per-user preferences, editable templates, delivery log with read tracking,
-- digests, and a Slack channel for the tenant.
ALTER TABLE marslab_schema.tenants ADD COLUMN IF NOT EXISTS slack_webhook_enc TEXT;
ALTER TABLE marslab_schema.tenants ADD COLUMN IF NOT EXISTS slack_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE marslab_schema.tenants ADD COLUMN IF NOT EXISTS broadcast_events JSONB NOT NULL DEFAULT '["critical_anomaly","integration_failing"]'::jsonb;

CREATE TABLE IF NOT EXISTS marslab_schema.notification_prefs (
  tenant_id  UUID NOT NULL,
  user_id    INTEGER NOT NULL,
  event_type VARCHAR(40) NOT NULL,
  inapp      BOOLEAN NOT NULL DEFAULT TRUE,
  email      BOOLEAN NOT NULL DEFAULT FALSE,
  digest     VARCHAR(10) NOT NULL DEFAULT 'instant' CHECK (digest IN ('instant','daily','weekly','off')),
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, user_id, event_type)
);

CREATE TABLE IF NOT EXISTS marslab_schema.notification_templates (
  tenant_id  UUID NOT NULL,
  event_type VARCHAR(40) NOT NULL,
  channel    VARCHAR(10) NOT NULL CHECK (channel IN ('inapp','email','chat')),
  subject    VARCHAR(255),
  body       TEXT NOT NULL,
  updated_by INTEGER,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (tenant_id, event_type, channel)
);

CREATE TABLE IF NOT EXISTS marslab_schema.notification_log (
  id              BIGSERIAL PRIMARY KEY,
  tenant_id       UUID NOT NULL,
  user_id         INTEGER,
  event_type      VARCHAR(40) NOT NULL,
  channel         VARCHAR(10) NOT NULL,
  status          VARCHAR(10) NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed','skipped')),
  subject         VARCHAR(255),
  body            TEXT,
  link            VARCHAR(255),
  renewal_id      INTEGER,
  notification_id INTEGER,
  dedupe_key      VARCHAR(160),
  digest          VARCHAR(10),
  error           TEXT,
  created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  sent_at         TIMESTAMP,
  read_at         TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_notification_log_user ON marslab_schema.notification_log(tenant_id, user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notification_log_queue ON marslab_schema.notification_log(tenant_id, status, channel) WHERE status = 'queued';
CREATE UNIQUE INDEX IF NOT EXISTS uq_notification_dedupe ON marslab_schema.notification_log(tenant_id, user_id, event_type, channel, dedupe_key) WHERE dedupe_key IS NOT NULL;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['notification_prefs','notification_templates','notification_log'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rmt_app') THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON marslab_schema.%I TO rmt_app', t);
    END IF;
    EXECUTE format('ALTER TABLE marslab_schema.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON marslab_schema.%I', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation_policy ON marslab_schema.%I
      USING (current_setting('app.bypass_rls', true) = 'on' OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
      WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)$p$, t);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rmt_app') THEN
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA marslab_schema TO rmt_app;
  END IF;
END $$;
