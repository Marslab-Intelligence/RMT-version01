-- M28: tickets raised by the system (sensitive Super Admin changes) or by people who cannot sign in.

-- Tickets: who created them, and room for people who could not sign in (no organisation known yet)
ALTER TABLE platform.support_tickets ADD COLUMN IF NOT EXISTS source VARCHAR(12) NOT NULL DEFAULT 'user';
ALTER TABLE platform.support_tickets DROP CONSTRAINT IF EXISTS support_tickets_source_check;
ALTER TABLE platform.support_tickets ADD CONSTRAINT support_tickets_source_check CHECK (source IN ('user', 'system', 'public'));
ALTER TABLE platform.support_tickets ALTER COLUMN tenant_id DROP NOT NULL;
ALTER TABLE platform.support_tickets ADD COLUMN IF NOT EXISTS contact_ip VARCHAR(64);
