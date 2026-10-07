-- Migration 024: Master Admin Profile & Security Settings
ALTER TABLE platform.master_admins
  ADD COLUMN IF NOT EXISTS avatar_url TEXT,
  ADD COLUMN IF NOT EXISTS phone VARCHAR(50);
