-- Who wrote the scenario (task 1.12b). "ready": the writer wrote it from an idea, paid in credits
-- when it was written. "own": the user wrote the lines and a small model filled in the English;
-- that model's cost (writer_cost_usd) is added to the price of the video instead.
ALTER TABLE projects ADD COLUMN source TEXT NOT NULL DEFAULT 'ready' CHECK (source IN ('ready', 'own'));
