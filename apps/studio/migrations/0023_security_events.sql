-- The security log (the owner's security review, 19 Dec 2026): suspicious things the server saw,
-- shown to admins in the panel and deleted after 30 days by the daily sweep. For a sign-in code,
-- only the last 4 digits of the number are kept, never the whole number.
CREATE TABLE IF NOT EXISTS security_events (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  address TEXT,
  user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  phone_tail TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS security_events_by_time ON security_events (created_at);

-- Alerts sent to the admins' phones: at most one an hour.
CREATE TABLE IF NOT EXISTS security_alerts (
  id TEXT PRIMARY KEY,
  events INTEGER NOT NULL,
  phones INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS security_alerts_by_time ON security_alerts (created_at);

-- The hourly ceiling on every sign-in code counts the codes by time.
CREATE INDEX IF NOT EXISTS otp_codes_by_time ON otp_codes (created_at);
