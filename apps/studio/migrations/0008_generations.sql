-- Generations (task 1.4): a draft becomes a video. The credits are held when it starts (the
-- hold's id is the generation's id), charged when it is done, and given back when it fails.
-- The prompts are copied in when it starts, so an edit made while it runs changes nothing.
CREATE TABLE IF NOT EXISTS generations (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  tier TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'image', 'video', 'saving', 'done', 'failed')),
  credits INTEGER NOT NULL CHECK (credits > 0),
  image_model TEXT NOT NULL,
  video_model TEXT NOT NULL,
  resolution TEXT NOT NULL,
  seconds INTEGER NOT NULL,
  image_prompt TEXT NOT NULL,
  video_prompt TEXT NOT NULL,
  image_job_id TEXT,
  video_job_id TEXT,
  -- Where the finished video is kept in R2.
  video_key TEXT,
  failure TEXT CHECK (failure IS NULL OR failure IN ('provider_failed', 'blocked', 'timed_out', 'internal')),
  -- What the models cost us, in USD, for the profit of each video (plan section 5).
  cost_usd REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  finished_at TEXT,
  CHECK (status <> 'done' OR video_key IS NOT NULL),
  CHECK (status <> 'failed' OR failure IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS generations_by_project ON generations (project_id, created_at);
CREATE INDEX IF NOT EXISTS generations_by_user ON generations (user_id, created_at);
-- At most one video of a project is made at a time.
CREATE UNIQUE INDEX IF NOT EXISTS generations_one_active
  ON generations (project_id) WHERE status NOT IN ('done', 'failed');
