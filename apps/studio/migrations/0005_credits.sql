-- Credits (task 1.2, plan sections 7 and 8). The ledger is only added to, never changed:
-- the balance is always the balance_after of the user's newest line.
-- A generation holds credits first ('hold'), then gives back what it did not use ('settle') or
-- all of it when it fails ('release'). A hold is closed by exactly one settle or release.
CREATE TABLE IF NOT EXISTS credit_ledger (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('trial', 'hold', 'settle', 'release')),
  ref_type TEXT,
  ref_id TEXT,
  balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
  created_at TEXT NOT NULL,
  CHECK (
    (reason = 'trial' AND delta > 0)
    OR (reason = 'hold' AND delta < 0 AND ref_type = 'hold' AND ref_id IS NOT NULL)
    OR (reason IN ('settle', 'release') AND delta >= 0 AND ref_type = 'hold' AND ref_id IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS credit_ledger_by_user ON credit_ledger (user_id, seq);
-- One trial per account, one hold line per hold, and one closing line (settle or release) per hold.
CREATE UNIQUE INDEX IF NOT EXISTS credit_ledger_one_trial ON credit_ledger (user_id) WHERE reason = 'trial';
CREATE UNIQUE INDEX IF NOT EXISTS credit_ledger_one_hold ON credit_ledger (ref_id) WHERE reason = 'hold';
CREATE UNIQUE INDEX IF NOT EXISTS credit_ledger_one_close ON credit_ledger (ref_id) WHERE reason IN ('settle', 'release');

CREATE TRIGGER IF NOT EXISTS credit_ledger_no_update
BEFORE UPDATE ON credit_ledger
BEGIN
  SELECT RAISE(ABORT, 'credit_ledger is append-only');
END;

-- The trial is once per phone number, even after the account is deleted and made again.
-- Only an HMAC of the number is kept here, with the server's AUTH_SECRET.
CREATE TABLE IF NOT EXISTS trial_grants (
  phone_hash TEXT PRIMARY KEY,
  granted_at TEXT NOT NULL
);
