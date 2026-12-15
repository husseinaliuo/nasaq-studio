-- Push notifications: the Expo push token of each phone a user signed in on, so the app can say
-- when a video is ready even when it is closed. A token moves to the account that signed in last
-- on that phone. Gone with the account (ON DELETE CASCADE) and removed on sign-out.
CREATE TABLE IF NOT EXISTS push_tokens (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('ios', 'android')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS push_tokens_by_user ON push_tokens (user_id);
