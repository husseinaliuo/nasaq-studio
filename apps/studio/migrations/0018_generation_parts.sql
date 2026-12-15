-- Long scenarios (16 Dec 2026): a video is made part by part, each part its own request to the
-- video model, and the parts are joined into one file. A generation started before this has no
-- rows here and is read as one part from its own columns. Parts with the same place and people
-- start from one first frame (frame_from names the part that draws it).
CREATE TABLE IF NOT EXISTS generation_parts (
  generation_id TEXT NOT NULL REFERENCES generations (id) ON DELETE CASCADE,
  n INTEGER NOT NULL CHECK (n >= 1),
  frame_from INTEGER NOT NULL CHECK (frame_from >= 1 AND frame_from <= n),
  image_model TEXT NOT NULL,
  seconds INTEGER NOT NULL,
  image_prompt TEXT NOT NULL,
  video_prompt TEXT NOT NULL,
  reference_urls_json TEXT,
  image_job_id TEXT,
  video_job_id TEXT,
  -- Where this part's video is kept in R2 until the parts are joined.
  video_key TEXT,
  -- What this part's models cost us, in USD.
  cost_usd REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (generation_id, n)
);
-- When the parts cannot be joined into one file, the app plays them one after another.
ALTER TABLE generations ADD COLUMN part_keys_json TEXT;
