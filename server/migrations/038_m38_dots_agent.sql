-- M38: Persistent 'Dots' agent — standing goals, scoped tool registry audit trail, feedback,
-- and the undo window for agent-made writes. Reuses renewal_risk / renewal_anomalies /
-- renewal_actions (M32) rather than a parallel ML schema.
CREATE TABLE IF NOT EXISTS marslab_schema.agent_dots (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL,
  created_by       INTEGER NOT NULL,
  title            VARCHAR(255) NOT NULL,
  goal_text        TEXT NOT NULL,
  monitoring_scope JSONB NOT NULL DEFAULT '{}'::jsonb,
  standards        JSONB NOT NULL DEFAULT '{}'::jsonb,
  authority_level  VARCHAR(12) NOT NULL DEFAULT 'propose' CHECK (authority_level IN ('propose','act_internal','act_external')),
  status           VARCHAR(12) NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','blocked','completed','cancelled')),
  blocked_reason   TEXT,
  state            JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_heartbeat_at TIMESTAMP,
  next_wake_at     TIMESTAMP,
  created_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_agent_dots_active ON marslab_schema.agent_dots(tenant_id, status) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS marslab_schema.agent_dot_steps (
  id          BIGSERIAL PRIMARY KEY,
  tenant_id   UUID NOT NULL,
  dot_id      UUID REFERENCES marslab_schema.agent_dots(id) ON DELETE CASCADE,
  step_index  INTEGER NOT NULL,
  tool        VARCHAR(60) NOT NULL,
  args        JSONB NOT NULL DEFAULT '{}'::jsonb,
  risk        VARCHAR(16) NOT NULL,
  status      VARCHAR(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','done','failed','skipped')),
  result      JSONB,
  explanation TEXT,
  requested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  decided_by  INTEGER,
  decided_at  TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_agent_dot_steps_pending ON marslab_schema.agent_dot_steps(tenant_id, status) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_agent_dot_steps_dot ON marslab_schema.agent_dot_steps(dot_id, step_index);

-- Every reversible write the agent makes, with a 24h undo window (applies to agent-authored
-- renewal_history rows and any other table a tool touches).
CREATE TABLE IF NOT EXISTS marslab_schema.agent_write_log (
  id           BIGSERIAL PRIMARY KEY,
  tenant_id    UUID NOT NULL,
  dot_id       UUID REFERENCES marslab_schema.agent_dots(id) ON DELETE SET NULL,
  step_id      BIGINT REFERENCES marslab_schema.agent_dot_steps(id) ON DELETE SET NULL,
  user_id      INTEGER NOT NULL,
  tool         VARCHAR(60) NOT NULL,
  entity_table VARCHAR(60) NOT NULL,
  entity_id    VARCHAR(60) NOT NULL,
  before_data  JSONB,
  after_data   JSONB,
  undo_sql     TEXT,
  undone_at    TIMESTAMP,
  created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_agent_write_log_undo ON marslab_schema.agent_write_log(tenant_id, created_at) WHERE undone_at IS NULL;

CREATE TABLE IF NOT EXISTS marslab_schema.agent_feedback (
  id          BIGSERIAL PRIMARY KEY,
  tenant_id   UUID NOT NULL,
  user_id     INTEGER NOT NULL,
  dot_id      UUID REFERENCES marslab_schema.agent_dots(id) ON DELETE SET NULL,
  step_id     BIGINT REFERENCES marslab_schema.agent_dot_steps(id) ON DELETE SET NULL,
  kind        VARCHAR(20) NOT NULL CHECK (kind IN ('thumbs_up','thumbs_down','edit','correction')),
  note        TEXT,
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS marslab_schema.agent_traces (
  id           BIGSERIAL PRIMARY KEY,
  tenant_id    UUID NOT NULL,
  dot_id       UUID REFERENCES marslab_schema.agent_dots(id) ON DELETE SET NULL,
  user_id      INTEGER,
  turn_summary TEXT NOT NULL,
  tools_used   JSONB NOT NULL DEFAULT '[]'::jsonb,
  latency_ms   INTEGER,
  fallback     BOOLEAN NOT NULL DEFAULT FALSE,
  created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['agent_dots','agent_dot_steps','agent_write_log','agent_feedback','agent_traces'] LOOP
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
