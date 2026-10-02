-- Migration 002: Milestone M1 Foundations
-- Advisory locks, job runs tracking, duplicate reminder suppression, and date consistency

CREATE TABLE IF NOT EXISTS job_runs (
  id SERIAL PRIMARY KEY,
  job_name VARCHAR(100) NOT NULL,
  status VARCHAR(50) NOT NULL DEFAULT 'running',
  started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  finished_at TIMESTAMP,
  error TEXT
);

CREATE INDEX IF NOT EXISTS idx_job_runs_name_started ON job_runs(job_name, started_at DESC);

CREATE TABLE IF NOT EXISTS reminder_dispatch_log (
  id SERIAL PRIMARY KEY,
  renewal_id INTEGER NOT NULL REFERENCES renewals(id) ON DELETE CASCADE,
  cycle_key VARCHAR(50) NOT NULL,
  step_id VARCHAR(50) NOT NULL,
  channel VARCHAR(50) NOT NULL,
  dispatched_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (renewal_id, cycle_key, step_id, channel)
);

CREATE INDEX IF NOT EXISTS idx_reminder_dispatch_renewal_cycle ON reminder_dispatch_log(renewal_id, cycle_key);
