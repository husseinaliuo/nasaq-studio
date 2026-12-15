-- Consents (plan sections 7 and 10). For now one kind: sending the user's words (and later their
-- photos) to the AI providers, asked before the first idea (Apple rule 5.1.2(i)). A consent taken
-- back keeps its row with revoked_at, as the record of what was agreed and when.
CREATE TABLE IF NOT EXISTS consents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('ai_processing')),
  version INTEGER NOT NULL CHECK (version > 0),
  granted_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS consents_one_active
  ON consents (user_id, kind) WHERE revoked_at IS NULL;
