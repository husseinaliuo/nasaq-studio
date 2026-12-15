-- Credits a team admin adds by hand (owner, 16 Dec 2026), as reason 'grant'. SQLite can't change
-- a CHECK, so the ledger is copied into a new table with the wider rule. Every line is kept as it
-- was (same seq and id); D1 Time Travel also keeps the database as it was before this ran.
PRAGMA defer_foreign_keys = true;

CREATE TABLE credit_ledger_new (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('trial', 'hold', 'settle', 'release', 'grant')),
  ref_type TEXT,
  ref_id TEXT,
  balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
  created_at TEXT NOT NULL,
  CHECK (
    (reason = 'trial' AND delta > 0)
    OR (reason = 'hold' AND delta < 0 AND ref_type = 'hold' AND ref_id IS NOT NULL)
    OR (reason IN ('settle', 'release') AND delta >= 0 AND ref_type = 'hold' AND ref_id IS NOT NULL)
    OR (reason = 'grant' AND delta > 0 AND ref_type = 'grant' AND ref_id IS NOT NULL)
  )
);

INSERT INTO credit_ledger_new (seq, id, user_id, delta, reason, ref_type, ref_id, balance_after, created_at)
SELECT seq, id, user_id, delta, reason, ref_type, ref_id, balance_after, created_at FROM credit_ledger;

DROP TRIGGER IF EXISTS credit_ledger_no_update;
DROP TABLE credit_ledger;
ALTER TABLE credit_ledger_new RENAME TO credit_ledger;

CREATE INDEX IF NOT EXISTS credit_ledger_by_user ON credit_ledger (user_id, seq);
CREATE UNIQUE INDEX IF NOT EXISTS credit_ledger_one_trial ON credit_ledger (user_id) WHERE reason = 'trial';
CREATE UNIQUE INDEX IF NOT EXISTS credit_ledger_one_hold ON credit_ledger (ref_id) WHERE reason = 'hold';
CREATE UNIQUE INDEX IF NOT EXISTS credit_ledger_one_close ON credit_ledger (ref_id) WHERE reason IN ('settle', 'release');
CREATE UNIQUE INDEX IF NOT EXISTS credit_ledger_one_grant ON credit_ledger (ref_id) WHERE reason = 'grant';

CREATE TRIGGER IF NOT EXISTS credit_ledger_no_update
BEFORE UPDATE ON credit_ledger
BEGIN
  SELECT RAISE(ABORT, 'credit_ledger is append-only');
END;
