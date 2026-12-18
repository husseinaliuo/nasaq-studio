-- In-App Purchases (Apple App Store & Google Play, plan section 8).
-- Widens credit_ledger to allow 'purchase' (store pack bought) and 'refund' (unused credits
-- clawed back on store refund), and adds the idempotent iap_purchases ledger keyed by
-- (platform, store_transaction_id) so duplicate receipts or retries can never double-credit.
PRAGMA defer_foreign_keys = true;

CREATE TABLE credit_ledger_new (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('trial', 'hold', 'settle', 'release', 'grant', 'purchase', 'refund')),
  ref_type TEXT,
  ref_id TEXT,
  balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
  created_at TEXT NOT NULL,
  CHECK (
    (reason = 'trial' AND delta > 0)
    OR (reason = 'hold' AND delta < 0 AND ref_type = 'hold' AND ref_id IS NOT NULL)
    OR (reason IN ('settle', 'release') AND delta >= 0 AND ref_type = 'hold' AND ref_id IS NOT NULL)
    OR (reason = 'grant' AND delta > 0 AND ref_type = 'grant' AND ref_id IS NOT NULL)
    OR (reason = 'purchase' AND delta > 0 AND ref_type = 'iap' AND ref_id IS NOT NULL)
    OR (reason = 'refund' AND delta <= 0 AND ref_type = 'iap_refund' AND ref_id IS NOT NULL)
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
CREATE UNIQUE INDEX IF NOT EXISTS credit_ledger_one_purchase ON credit_ledger (ref_id) WHERE reason = 'purchase';
CREATE UNIQUE INDEX IF NOT EXISTS credit_ledger_one_refund ON credit_ledger (ref_id) WHERE reason = 'refund';

CREATE TRIGGER IF NOT EXISTS credit_ledger_no_update
BEFORE UPDATE ON credit_ledger
BEGIN
  SELECT RAISE(ABORT, 'credit_ledger is append-only');
END;

CREATE TABLE IF NOT EXISTS iap_purchases (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('ios', 'android')),
  environment TEXT NOT NULL CHECK (environment IN ('production', 'sandbox')),
  store_transaction_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  pack_id TEXT NOT NULL,
  credits INTEGER NOT NULL CHECK (credits > 0),
  price_usd REAL NOT NULL,
  currency TEXT,
  price_minor INTEGER,
  status TEXT NOT NULL CHECK (status IN ('fulfilled', 'refunded')),
  purchase_token TEXT,
  created_at TEXT NOT NULL,
  refunded_at TEXT,
  UNIQUE (platform, store_transaction_id)
);

CREATE INDEX IF NOT EXISTS iap_purchases_by_user ON iap_purchases (user_id, created_at);
CREATE INDEX IF NOT EXISTS iap_purchases_by_token
  ON iap_purchases (platform, purchase_token) WHERE purchase_token IS NOT NULL;
