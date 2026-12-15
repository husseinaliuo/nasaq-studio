-- Admin (task 1.8, plan sections 7 and 11). Every staff action is written to audit_log.
CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  actor_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  before TEXT,
  after TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS audit_log_newest ON audit_log (created_at);

-- A moderator can hide a reported video from its owner. The file is kept, nothing is deleted.
ALTER TABLE generations ADD COLUMN hidden_at TEXT;
