-- Reports (task 1.5, plan section 10 step 4): the "report" button on every video. They wait in a
-- queue for the admin panel (task 1.8). One open report per person per video.
CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  reporter_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('generation')),
  target_id TEXT NOT NULL,
  reason TEXT NOT NULL
    CHECK (reason IN ('sexual', 'minor', 'violence', 'hate', 'real_person', 'copyright', 'other')),
  note TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS reports_open ON reports (status, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS reports_one_open
  ON reports (reporter_id, target_type, target_id) WHERE status = 'open';
