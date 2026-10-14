-- M25: profile photo for every organisation user (stored as a small, resized data URL).
ALTER TABLE marslab_schema.users ADD COLUMN IF NOT EXISTS avatar_url TEXT;
