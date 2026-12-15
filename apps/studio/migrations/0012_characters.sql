-- Saved characters (task 1.9): a person the user describes once and casts in any video. look_en
-- is the English look the writer made the first time, kept so the next videos draw the same
-- person; it is cleared when the description or style changes.
CREATE TABLE IF NOT EXISTS characters (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 30),
  description TEXT NOT NULL CHECK (length(description) BETWEEN 1 AND 200),
  style TEXT NOT NULL CHECK (style IN ('realistic', 'cartoon', 'anime', '3d')),
  look_en TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS characters_by_user ON characters (user_id, created_at);
