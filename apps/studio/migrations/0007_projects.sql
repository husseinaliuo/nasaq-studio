-- Projects (task 1.3): an idea and the scenario written for it, kept as a draft the user edits
-- before anything is generated. scenario_json holds the checked scenario (Arabic lines and the
-- English prompts); the app only ever sees the lines.
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  idea TEXT NOT NULL,
  template_id TEXT NOT NULL,
  dialect_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('writing', 'draft', 'refused', 'failed')),
  scenario_json TEXT,
  refusal_reason TEXT,
  -- What writing the scenario cost us (Claude), and how long it took: plan section 9 measures both.
  writer_cost_usd REAL NOT NULL DEFAULT 0,
  writer_ms INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (status <> 'draft' OR scenario_json IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS projects_by_user ON projects (user_id, created_at);
