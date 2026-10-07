-- Migration 017: Service Groups and Assigned Users on Categories
ALTER TABLE marslab_schema.categories 
ADD COLUMN IF NOT EXISTS group_name VARCHAR(150) DEFAULT NULL,
ADD COLUMN IF NOT EXISTS assigned_user_id INTEGER REFERENCES marslab_schema.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_categories_group_name ON marslab_schema.categories(tenant_id, group_name);
CREATE INDEX IF NOT EXISTS idx_categories_assigned_user ON marslab_schema.categories(assigned_user_id);
