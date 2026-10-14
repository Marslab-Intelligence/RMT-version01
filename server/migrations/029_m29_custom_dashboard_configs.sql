-- M29: Custom Dashboard Configurations with Intelligent RBAC Scoping
CREATE TABLE IF NOT EXISTS marslab_schema.user_dashboard_configs (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES marslab_schema.users(id) ON DELETE CASCADE,
  tenant_id UUID REFERENCES marslab_schema.tenants(id) ON DELETE CASCADE,
  is_enabled BOOLEAN DEFAULT FALSE,
  active_template VARCHAR(100) DEFAULT 'executive_velocity',
  layout_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(user_id)
);

CREATE INDEX IF NOT EXISTS idx_user_dashboard_user_id ON marslab_schema.user_dashboard_configs(user_id);
