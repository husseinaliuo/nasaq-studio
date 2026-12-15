-- Character photos (the owner's decision, 15 Dec 2026): a user may give a photo for any person in
-- their scenario, and the first frame is drawn from it. No model checks the photo (the owner's
-- call); the user confirms they may use it and that the people in it agreed, and that is kept
-- here with the time. A photo is kept 30 days at most (expires_at), and goes at once with its
-- account. The file itself is in R2 under key.
CREATE TABLE IF NOT EXISTS photos (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  bytes INTEGER NOT NULL CHECK (bytes > 0),
  rights_confirmed_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS photos_by_user ON photos (user_id, created_at);
CREATE INDEX IF NOT EXISTS photos_by_expiry ON photos (expires_at);

-- Which person of a project has a photo: {"a": "<photo id>", ...}. Null when none has.
ALTER TABLE projects ADD COLUMN photos_json TEXT;

-- The signed links to the photos the first frame is drawn from, made when the video starts.
ALTER TABLE generations ADD COLUMN reference_urls_json TEXT;
