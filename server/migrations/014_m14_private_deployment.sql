-- Migration 014: Milestone M14 — Private Deployment & Offline License Engine
-- Tracks single-node or airgapped private deployment license state and monotonic clock

CREATE TABLE IF NOT EXISTS marslab_schema.license_state (
  id                     INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  license_key            TEXT NOT NULL,
  license_payload        JSONB NOT NULL,
  status                 VARCHAR(20) NOT NULL DEFAULT 'ACTIVE', -- 'ACTIVE', 'GRACE', 'EXPIRED', 'TAMPERED'
  last_known_timestamp   TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  heartbeat_last_attempt TIMESTAMP WITH TIME ZONE,
  heartbeat_enabled      BOOLEAN DEFAULT FALSE,
  created_at             TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at             TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rmt_app') THEN
    GRANT ALL ON marslab_schema.license_state TO rmt_app;
  END IF;
END $$;
