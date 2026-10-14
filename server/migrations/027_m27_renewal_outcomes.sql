-- M27: a permanent ledger of renewal outcomes, for the CEO Quarter Review.
-- A contract row only describes its CURRENT cycle: "Renew" moves the date forward, so without a ledger the fact that
-- a past cycle was renewed disappears. One row here = one finished cycle, written when a person records the renewal.

CREATE TABLE IF NOT EXISTS marslab_schema.renewal_outcomes (
  id                    BIGSERIAL PRIMARY KEY,
  tenant_id             UUID NOT NULL,
  renewal_id            INTEGER,
  unique_id             VARCHAR(50),
  client_name           VARCHAR(255),
  service               VARCHAR(255),
  vendor                VARCHAR(255),
  owner                 VARCHAR(255),
  department_id         INTEGER,
  cycle_date            DATE NOT NULL,                 -- the renewal date of the cycle that was just completed
  value                 NUMERIC(15,2),
  profit                NUMERIC(15,2),
  total_sales_cost      NUMERIC(15,2),
  invoice_value         NUMERIC(15,2),
  payment_amount        NUMERIC(15,2),
  invoice_sent_date     DATE,
  payment_received_date DATE,
  outcome               VARCHAR(10) NOT NULL DEFAULT 'renewed' CHECK (outcome IN ('renewed', 'lost')),
  new_renewal_date      DATE,
  source                VARCHAR(20) NOT NULL DEFAULT 'renew_action',   -- renew_action | backfill | demo
  recorded_by           INTEGER,
  recorded_at           TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_renewal_outcomes_cycle ON marslab_schema.renewal_outcomes (tenant_id, renewal_id, cycle_date) WHERE renewal_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_renewal_outcomes_tenant_date ON marslab_schema.renewal_outcomes (tenant_id, cycle_date);

-- Fixed loss reasons (the app groups free text into these when this is empty)
ALTER TABLE marslab_schema.renewals ADD COLUMN IF NOT EXISTS loss_reason VARCHAR(40);

DO $$
BEGIN
  ALTER TABLE marslab_schema.renewal_outcomes ENABLE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS tenant_isolation_policy ON marslab_schema.renewal_outcomes;
  CREATE POLICY tenant_isolation_policy ON marslab_schema.renewal_outcomes
    USING (current_setting('app.bypass_rls', true) = 'on' OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
    WITH CHECK (current_setting('app.bypass_rls', true) = 'on' OR tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'rmt_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON marslab_schema.renewal_outcomes TO rmt_app;
    GRANT USAGE, SELECT ON SEQUENCE marslab_schema.renewal_outcomes_id_seq TO rmt_app;
  END IF;
END $$;

-- One-time backfill: every earlier "Renew" click is in renewal_history with the date and value it replaced.
INSERT INTO marslab_schema.renewal_outcomes (tenant_id, renewal_id, unique_id, client_name, service, vendor, owner, department_id, cycle_date, value, outcome, new_renewal_date, source, recorded_by, recorded_at)
SELECT r.tenant_id, r.id, r.unique_id, r.client_name, COALESCE(NULLIF(h.previous_data::jsonb ->> 'service', ''), r.service), r.vendor, r.owner, r.department_id,
       (h.previous_data::jsonb ->> 'renewal_date')::date,
       NULLIF(h.previous_data::jsonb ->> 'value', '')::numeric,
       'renewed', NULLIF(h.new_data::jsonb ->> 'renewal_date', '')::date, 'backfill', h.performed_by, h.performed_at
  FROM marslab_schema.renewal_history h
  JOIN marslab_schema.renewals r ON r.id = h.renewal_id
 WHERE h.action = 'renewed'
   AND h.previous_data IS NOT NULL AND h.previous_data ~ '^\s*\{'
   AND (h.previous_data::jsonb ->> 'renewal_date') ~ '^\d{4}-\d{2}-\d{2}'
ON CONFLICT DO NOTHING;
