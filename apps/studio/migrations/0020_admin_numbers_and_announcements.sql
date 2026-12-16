-- The panel's numbers tab and its notifications (owner, 16 Dec 2026).

-- The numbers tab counts by day: these let it read a period without going through every row.
CREATE INDEX IF NOT EXISTS generations_by_created ON generations (created_at);
CREATE INDEX IF NOT EXISTS projects_by_created ON projects (created_at);
CREATE INDEX IF NOT EXISTS users_by_created ON users (created_at);
CREATE INDEX IF NOT EXISTS provider_spend_by_created ON provider_spend (created_at);
CREATE INDEX IF NOT EXISTS credit_ledger_by_created ON credit_ledger (created_at);

-- Offers from the team reach only those who turned them on in the app, and they can turn them
-- off again at any time (Apple's App Review Guideline 4.5.4). Off for every account until then.
ALTER TABLE users ADD COLUMN push_offers INTEGER NOT NULL DEFAULT 0 CHECK (push_offers IN (0, 1));

-- What the team sent from the panel, and how many phones took it. The words are the team's own,
-- never a user's. Sending the same id twice sends it once.
CREATE TABLE IF NOT EXISTS announcements (
  id TEXT PRIMARY KEY,
  actor_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('notice', 'offer')),
  audience TEXT NOT NULL CHECK (audience IN ('all', 'user', 'self')),
  -- For audience 'user': whose phones. Emptied when that account is deleted.
  target_user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  screen TEXT NOT NULL CHECK (screen IN ('home', 'new', 'credits')),
  phones INTEGER NOT NULL DEFAULT 0 CHECK (phones >= 0),
  accepted INTEGER NOT NULL DEFAULT 0 CHECK (accepted >= 0),
  failed INTEGER NOT NULL DEFAULT 0 CHECK (failed >= 0),
  status TEXT NOT NULL CHECK (status IN ('sending', 'sent', 'failed')),
  created_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS announcements_newest ON announcements (created_at);
