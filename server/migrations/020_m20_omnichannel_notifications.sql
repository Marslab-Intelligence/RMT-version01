-- Migration 020: Milestone M20 — Omnichannel Notifications (WhatsApp Business & Teams/Cliq Webhooks)
-- Adds channel configuration fields to tenants and updates demo renewal contact numbers

ALTER TABLE marslab_schema.tenants 
ADD COLUMN IF NOT EXISTS whatsapp_business_number VARCHAR(30) DEFAULT '9498540135',
ADD COLUMN IF NOT EXISTS whatsapp_waba_id VARCHAR(100),
ADD COLUMN IF NOT EXISTS whatsapp_enabled BOOLEAN DEFAULT true,
ADD COLUMN IF NOT EXISTS team_channel_type VARCHAR(20) DEFAULT 'teams',
ADD COLUMN IF NOT EXISTS teams_webhook_url TEXT,
ADD COLUMN IF NOT EXISTS teams_group_id VARCHAR(100),
ADD COLUMN IF NOT EXISTS cliq_webhook_url TEXT,
ADD COLUMN IF NOT EXISTS channel_status JSONB DEFAULT '{"whatsapp": "active", "team": "connected"}'::jsonb;

-- Ensure default business number is 9498540135 for all existing tenants
UPDATE marslab_schema.tenants 
SET whatsapp_business_number = '9498540135' 
WHERE whatsapp_business_number IS NULL OR whatsapp_business_number = '';

-- Set receiver WhatsApp number 9003162394 for key demo renewal records
UPDATE marslab_schema.renewals 
SET contact_number = '9003162394' 
WHERE unique_id IN ('DEMO-0013', 'DEMO-0044', 'DEMO-0011', 'DEMO-0039')
   OR id IN (105, 322, 38, 170);
