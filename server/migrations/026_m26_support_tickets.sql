-- M26: Support tickets raised by organisation users and solved from the Master Console.
-- Also adds a restricted "support_agent" platform role that can only work on tickets.

ALTER TABLE platform.master_admins ADD COLUMN IF NOT EXISTS role VARCHAR(30) NOT NULL DEFAULT 'owner';
ALTER TABLE platform.master_admins DROP CONSTRAINT IF EXISTS master_admins_role_check;
ALTER TABLE platform.master_admins ADD CONSTRAINT master_admins_role_check CHECK (role IN ('owner', 'support_agent'));

CREATE SEQUENCE IF NOT EXISTS platform.support_ticket_seq START 1001;

CREATE TABLE IF NOT EXISTS platform.support_tickets (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_no       VARCHAR(20) NOT NULL UNIQUE,
  tenant_id       UUID NOT NULL REFERENCES marslab_schema.tenants(id) ON DELETE CASCADE,
  user_id         INTEGER,
  user_name       VARCHAR(255),
  user_email      VARCHAR(255),
  user_role       VARCHAR(30),
  category        VARCHAR(40) NOT NULL DEFAULT 'other',
  priority        VARCHAR(10) NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  subject         VARCHAR(200) NOT NULL,
  description     TEXT NOT NULL,
  page_url        VARCHAR(500),
  status          VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'waiting_user', 'resolved', 'closed')),
  assigned_to     UUID REFERENCES platform.master_admins(id) ON DELETE SET NULL,
  user_unread     BOOLEAN NOT NULL DEFAULT FALSE,   -- support replied; the user has not looked yet
  support_unread  BOOLEAN NOT NULL DEFAULT TRUE,    -- the user wrote; support has not looked yet
  created_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  resolved_at     TIMESTAMP WITH TIME ZONE
);
CREATE INDEX IF NOT EXISTS idx_support_tickets_tenant ON platform.support_tickets(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON platform.support_tickets(status, created_at DESC);

CREATE TABLE IF NOT EXISTS platform.support_messages (
  id            BIGSERIAL PRIMARY KEY,
  ticket_id     UUID NOT NULL REFERENCES platform.support_tickets(id) ON DELETE CASCADE,
  author_type   VARCHAR(10) NOT NULL CHECK (author_type IN ('user', 'support', 'system')),
  author_name   VARCHAR(255),
  body          TEXT NOT NULL,
  is_internal   BOOLEAN NOT NULL DEFAULT FALSE,     -- internal notes are never shown to the user
  created_at    TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_support_messages_ticket ON platform.support_messages(ticket_id, created_at);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rmt_app') THEN
    GRANT USAGE ON SCHEMA platform TO rmt_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON platform.support_tickets, platform.support_messages TO rmt_app;
    GRANT USAGE, SELECT ON SEQUENCE platform.support_ticket_seq, platform.support_messages_id_seq TO rmt_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rmt_platform') THEN
    GRANT USAGE ON SCHEMA platform TO rmt_platform;
    GRANT SELECT, INSERT, UPDATE, DELETE ON platform.support_tickets, platform.support_messages TO rmt_platform;
    GRANT USAGE, SELECT ON SEQUENCE platform.support_ticket_seq, platform.support_messages_id_seq TO rmt_platform;
  END IF;
END $$;
