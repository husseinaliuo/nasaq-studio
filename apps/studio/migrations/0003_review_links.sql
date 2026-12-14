-- Links to the test files (task 0.7) for the owner to watch. They live here, in the private
-- database, because the run pages of the repository are public. Each link opens one file in R2
-- for a few days (the signature and expiry are in the URL). Staging only writes here.
CREATE TABLE IF NOT EXISTS review_links (
  r2_key TEXT PRIMARY KEY,
  experiment TEXT NOT NULL,
  job_id TEXT NOT NULL,
  url TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS review_links_by_experiment ON review_links (experiment, updated_at);
