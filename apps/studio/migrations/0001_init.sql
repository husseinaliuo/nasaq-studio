-- Phase 0: proves that migrations run in every environment.
-- The real tables (section 7 of the build plan) arrive in Phase 1, task 1.1.
CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT OR IGNORE INTO app_meta (key, value) VALUES ('schema_phase', '0');
