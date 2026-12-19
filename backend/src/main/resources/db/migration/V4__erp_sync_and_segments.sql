-- Preserve existing CRM records; never seed real customer data into the public repository.
ALTER TABLE customers
  ADD COLUMN erp_customer_id VARCHAR(100) UNIQUE,
  ADD COLUMN erp_owner_id VARCHAR(100),
  ADD COLUMN erp_updated_at TIMESTAMPTZ,
  ADD COLUMN erp_last_synced_at TIMESTAMPTZ,
  ADD COLUMN erp_order_count INTEGER NOT NULL DEFAULT 0 CHECK (erp_order_count >= 0),
  ADD COLUMN erp_total_spend_cents BIGINT NOT NULL DEFAULT 0 CHECK (erp_total_spend_cents >= 0),
  ADD COLUMN erp_next_follow_up_at DATE,
  ADD COLUMN erp_budget_range VARCHAR(100),
  ADD COLUMN erp_notes TEXT,
  ADD COLUMN do_not_email BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN email_marketing_consent BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN email_consent_source VARCHAR(140);
CREATE INDEX idx_customers_erp_owner ON customers(erp_owner_id);
CREATE INDEX idx_customers_order_tier ON customers(erp_order_count, erp_total_spend_cents);
CREATE TABLE erp_sync_runs (
  id BIGSERIAL PRIMARY KEY,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  status VARCHAR(24) NOT NULL CHECK (status IN ('SUCCESS','FAILED')),
  fetched_count INTEGER NOT NULL DEFAULT 0,
  imported_count INTEGER NOT NULL DEFAULT 0,
  updated_count INTEGER NOT NULL DEFAULT 0,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  detail VARCHAR(400)
);
CREATE INDEX idx_erp_sync_runs_started ON erp_sync_runs(started_at DESC);
