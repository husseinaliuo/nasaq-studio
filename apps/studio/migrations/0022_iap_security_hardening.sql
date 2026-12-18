-- IAP security hardening.
-- 1) Redeemed store transactions must outlive the buyer's account: deleting a user used to
--    cascade-delete their iap_purchases rows, so the same Apple transaction / Google purchase
--    token could be redeemed again by a new account. user_id becomes nullable with
--    ON DELETE SET NULL, and purchases of deleted accounts stay as ownerless records.
-- 2) A Google purchase token can be redeemed only once: UNIQUE (platform, purchase_token).
PRAGMA defer_foreign_keys = true;

CREATE TABLE iap_purchases_new (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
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

INSERT INTO iap_purchases_new (id, user_id, platform, environment, store_transaction_id, product_id,
  pack_id, credits, price_usd, currency, price_minor, status, purchase_token, created_at, refunded_at)
SELECT id, user_id, platform, environment, store_transaction_id, product_id,
  pack_id, credits, price_usd, currency, price_minor, status, purchase_token, created_at, refunded_at
FROM iap_purchases;

DROP TABLE iap_purchases;
ALTER TABLE iap_purchases_new RENAME TO iap_purchases;

-- If the same token was somehow recorded twice, keep the token only on the earliest row so the
-- unique index can be created; the store_transaction_id still identifies every row.
UPDATE iap_purchases SET purchase_token = NULL
WHERE purchase_token IS NOT NULL
  AND rowid NOT IN (
    SELECT MIN(rowid) FROM iap_purchases WHERE purchase_token IS NOT NULL
    GROUP BY platform, purchase_token
  );

CREATE INDEX IF NOT EXISTS iap_purchases_by_user ON iap_purchases (user_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS iap_purchases_token_unique
  ON iap_purchases (platform, purchase_token) WHERE purchase_token IS NOT NULL;
