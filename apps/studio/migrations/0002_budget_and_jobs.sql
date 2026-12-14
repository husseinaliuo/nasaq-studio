-- Phase 0, decision 3 (14 December 2026): the budget for real tests, and the jobs they start.

-- Every paid media request is written here before it is sent ('reserved'), in the same step
-- that checks the budget; it becomes 'spent' or 'released' (not charged) when the job ends.
-- Text calls are recorded as 'spent' with capped = 0: outside every limit.
-- Money in millionths of a US dollar, so sums never drift.
CREATE TABLE provider_spend (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  model_id TEXT NOT NULL,
  experiment TEXT NOT NULL,
  job_id TEXT,
  usd_micros INTEGER NOT NULL CHECK (usd_micros >= 0),
  cost_source TEXT NOT NULL,
  capped INTEGER NOT NULL CHECK (capped IN (0, 1)),
  status TEXT NOT NULL CHECK (status IN ('reserved', 'spent', 'released')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX provider_spend_by_provider ON provider_spend (provider, capped, status);
CREATE INDEX provider_spend_by_experiment ON provider_spend (experiment, capped, status);

-- Jobs of the Phase 0 tests: the gateway's job record as JSON. Phase 1 has its own jobs table.
CREATE TABLE gateway_jobs (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  experiment TEXT,
  model_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  status TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX gateway_jobs_by_experiment ON gateway_jobs (experiment, created_at);
