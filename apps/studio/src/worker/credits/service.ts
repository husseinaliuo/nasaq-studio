import { HISTORY_LIMIT, PRICING, type LedgerEntry, type LedgerReason } from '@nasaq/api';
import type { SqlDatabase } from '@nasaq/gateway';
import { hmac } from '../auth/service';

/*
 * Credits (plan sections 7 and 8). Every change is one line in credit_ledger, written by one
 * SQL statement that reads the newest balance and refuses to go below zero. D1 runs a statement
 * at a time per database, so two generations started together can never spend the same credit.
 */

export class CreditError extends Error {
  constructor(
    readonly code: 'INSUFFICIENT_CREDITS' | 'HOLD_NOT_FOUND' | 'HOLD_CLOSED' | 'INVALID_AMOUNT',
  ) {
    super(code);
  }
}

export interface CreditDeps {
  db: SqlDatabase;
  /** AUTH_SECRET: phone numbers in trial_grants are kept only as HMACs with it. */
  secret: string;
  now?: () => number;
  trialCredits?: number;
}

export interface Hold {
  id: string;
  userId: string;
  amount: number;
}

const BALANCE = `COALESCE((SELECT balance_after FROM credit_ledger WHERE user_id = ?2 ORDER BY seq DESC LIMIT 1), 0)`;

/** Holds for a scenario carry this prefix in their id, so the history can name them. */
export const SCENARIO_HOLD_PREFIX = 'scenario:';

interface LedgerRow {
  id: string;
  ref_id: string | null;
  delta: number;
  reason: LedgerReason;
  balance_after: number;
  created_at: string;
}

export class CreditService {
  private readonly now: () => number;
  private readonly trialCredits: number;

  constructor(private readonly d: CreditDeps) {
    this.now = d.now ?? Date.now;
    this.trialCredits = d.trialCredits ?? PRICING.trialCredits;
  }

  private iso() {
    return new Date(this.now()).toISOString();
  }

  async balance(userId: string): Promise<number> {
    const row = await this.d.db
      .prepare(`SELECT ${BALANCE.replace('?2', '?1')} AS balance`)
      .bind(userId)
      .first<{ balance: number }>();
    return row?.balance ?? 0;
  }

  async history(userId: string, limit = HISTORY_LIMIT): Promise<LedgerEntry[]> {
    const { results } = await this.d.db
      .prepare(
        'SELECT id, ref_id, delta, reason, balance_after, created_at FROM credit_ledger WHERE user_id = ?1 ORDER BY seq DESC LIMIT ?2',
      )
      .bind(userId, limit)
      .all<LedgerRow>();
    return results.map((r) => ({
      id: r.id,
      delta: r.delta,
      reason: r.reason,
      item:
        r.reason === 'purchase' || r.reason === 'refund'
          ? 'pack'
          : r.ref_id?.startsWith(SCENARIO_HOLD_PREFIX)
            ? 'scenario'
            : 'video',
      balanceAfter: r.balance_after,
      createdAt: r.created_at,
    }));
  }

  /**
   * The free trial, once per phone number for ever: a deleted account made again with the same
   * number gets nothing. Safe to call on every sign-in. If the second step is lost, the next
   * sign-in finishes it; the number can never get the trial twice.
   */
  async grantTrial(user: { id: string; phone: string }): Promise<boolean> {
    if (this.trialCredits <= 0) return false;
    const phoneHash = await hmac(this.d.secret, `trial:${user.phone}`);
    const t = this.iso();
    const granted = await this.d.db
      .prepare(
        `INSERT INTO credit_ledger (id, user_id, delta, reason, balance_after, created_at)
         SELECT ?1, ?2, ?3, 'trial', ${BALANCE} + ?3, ?4
         WHERE NOT EXISTS (SELECT 1 FROM trial_grants WHERE phone_hash = ?5)
         ON CONFLICT DO NOTHING`,
      )
      .bind(crypto.randomUUID(), user.id, this.trialCredits, t, phoneHash)
      .run();
    // Mark the number only once this account has its trial line (now or from an earlier try).
    const has = await this.d.db
      .prepare("SELECT 1 AS yes FROM credit_ledger WHERE user_id = ?1 AND reason = 'trial'")
      .bind(user.id)
      .first<{ yes: number }>();
    if (has) {
      await this.d.db
        .prepare(
          'INSERT INTO trial_grants (phone_hash, granted_at) VALUES (?1, ?2) ON CONFLICT DO NOTHING',
        )
        .bind(phoneHash, t)
        .run();
    }
    return granted.meta.changes === 1;
  }

  /**
   * Credits a team admin adds by hand. `grantId` makes it safe to retry: the same id never adds
   * twice. Returns the new balance.
   */
  async grant(userId: string, amount: number, grantId: string = crypto.randomUUID()) {
    if (!Number.isInteger(amount) || amount <= 0) throw new CreditError('INVALID_AMOUNT');
    await this.d.db
      .prepare(
        `INSERT INTO credit_ledger (id, user_id, delta, reason, ref_type, ref_id, balance_after, created_at)
         SELECT ?1, ?2, ?3, 'grant', 'grant', ?4, ${BALANCE} + ?3, ?5
         WHERE true
         ON CONFLICT DO NOTHING`,
      )
      .bind(crypto.randomUUID(), userId, amount, grantId, this.iso())
      .run();
    return this.balance(userId);
  }

  /**
   * Credits bought via Apple App Store or Google Play IAP. `purchaseId` guarantees idempotency:
   * the same purchase can never add credits twice even on retries.
   */
  async creditPurchase(
    userId: string,
    amount: number,
    purchaseId: string,
  ): Promise<{ balance: number; added: boolean }> {
    if (!Number.isInteger(amount) || amount <= 0) throw new CreditError('INVALID_AMOUNT');
    const result = await this.d.db
      .prepare(
        `INSERT INTO credit_ledger (id, user_id, delta, reason, ref_type, ref_id, balance_after, created_at)
         SELECT ?1, ?2, ?3, 'purchase', 'iap', ?4, ${BALANCE} + ?3, ?5
         WHERE true
         ON CONFLICT DO NOTHING`,
      )
      .bind(crypto.randomUUID(), userId, amount, purchaseId, this.iso())
      .run();
    return { balance: await this.balance(userId), added: result.meta.changes === 1 };
  }

  /**
   * Store refund clawback (plan section 8): deducts up to `amount` from the user's remaining
   * balance without ever dropping below zero. `purchaseId` guarantees idempotency.
   */
  async clawbackRefund(
    userId: string,
    amount: number,
    purchaseId: string,
  ): Promise<{ balance: number; deducted: number }> {
    if (!Number.isInteger(amount) || amount <= 0) throw new CreditError('INVALID_AMOUNT');
    const before = await this.balance(userId);
    const result = await this.d.db
      .prepare(
        `INSERT INTO credit_ledger (id, user_id, delta, reason, ref_type, ref_id, balance_after, created_at)
         SELECT ?1, ?2, -MIN(?3, ${BALANCE}), 'refund', 'iap_refund', ?4,
                ${BALANCE} - MIN(?3, ${BALANCE}), ?5
         WHERE true
         ON CONFLICT DO NOTHING`,
      )
      .bind(crypto.randomUUID(), userId, amount, purchaseId, this.iso())
      .run();
    const after = await this.balance(userId);
    return {
      balance: after,
      deducted: result.meta.changes === 1 ? Math.max(0, before - after) : 0,
    };
  }

  /**
   * Holds credits for a job before it starts. Refuses with INSUFFICIENT_CREDITS rather than
   * going below zero. `holdId` makes it safe to retry: the same id never holds twice.
   */
  async hold(userId: string, amount: number, holdId: string = crypto.randomUUID()): Promise<Hold> {
    if (!Number.isInteger(amount) || amount <= 0) throw new CreditError('INVALID_AMOUNT');
    const result = await this.d.db
      .prepare(
        `INSERT INTO credit_ledger (id, user_id, delta, reason, ref_type, ref_id, balance_after, created_at)
         SELECT ?1, ?2, -?3, 'hold', 'hold', ?4, ${BALANCE} - ?3, ?5
         WHERE ${BALANCE} >= ?3
         ON CONFLICT DO NOTHING`,
      )
      .bind(crypto.randomUUID(), userId, amount, holdId, this.iso())
      .run();
    if (result.meta.changes === 1) return { id: holdId, userId, amount };
    const existing = await this.findHold(holdId);
    // A retry with the same id gets the same hold back; the id can't be reused for another one.
    if (existing && existing.userId === userId && existing.amount === amount) return existing;
    if (existing) throw new CreditError('INVALID_AMOUNT');
    throw new CreditError('INSUFFICIENT_CREDITS');
  }

  /** The job finished: charges `charged` (at most what was held) and gives the rest back. */
  async settle(holdId: string, charged: number): Promise<void> {
    const hold = await this.findHold(holdId);
    if (!hold) throw new CreditError('HOLD_NOT_FOUND');
    if (!Number.isInteger(charged) || charged < 0 || charged > hold.amount) {
      throw new CreditError('INVALID_AMOUNT');
    }
    await this.close(hold, 'settle', hold.amount - charged);
  }

  /** The job failed: every held credit goes back (plan: "the failure returns the credit"). */
  async release(holdId: string): Promise<void> {
    const hold = await this.findHold(holdId);
    if (!hold) throw new CreditError('HOLD_NOT_FOUND');
    await this.close(hold, 'release', hold.amount);
  }

  private async close(hold: Hold, reason: 'settle' | 'release', giveBack: number) {
    const result = await this.d.db
      .prepare(
        `INSERT INTO credit_ledger (id, user_id, delta, reason, ref_type, ref_id, balance_after, created_at)
         SELECT ?1, ?2, ?3, ?4, 'hold', ?5, ${BALANCE} + ?3, ?6
         WHERE true
         ON CONFLICT DO NOTHING`,
      )
      .bind(crypto.randomUUID(), hold.userId, giveBack, reason, hold.id, this.iso())
      .run();
    if (result.meta.changes !== 1) throw new CreditError('HOLD_CLOSED');
  }

  private async findHold(holdId: string): Promise<Hold | null> {
    const row = await this.d.db
      .prepare(
        "SELECT user_id, delta FROM credit_ledger WHERE ref_type = 'hold' AND ref_id = ?1 AND reason = 'hold'",
      )
      .bind(holdId)
      .first<{ user_id: string; delta: number }>();
    return row ? { id: holdId, userId: row.user_id, amount: -row.delta } : null;
  }
}
