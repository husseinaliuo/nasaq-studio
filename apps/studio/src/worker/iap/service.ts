/**
 * Idempotent In-App Purchase verification, credit fulfillment, and refund clawback service.
 */
import {
  findPackByProductId,
  PRICING,
  type IapCatalogResponse,
  type IapErrorCode,
  type IapPlatform,
  type IapVerifyRequest,
  type IapVerifyResponse,
  type Pricing,
} from '@nasaq/api';
import type { SqlDatabase } from '@nasaq/gateway';
import type { CreditService } from '../credits/service';
import {
  lookupAppleTransaction,
  verifyAppleTransaction,
  type AppleIapConfig,
  type AppleLookupOutcome,
  type AppleVerifyOutcome,
} from './apple';
import { verifyGooglePurchase, type GooglePlayConfig, type GoogleVerifyOutcome } from './google';

export class IapError extends Error {
  constructor(
    readonly code: IapErrorCode,
    readonly status: 400 | 403 | 409 | 502 | 503,
  ) {
    super(code);
  }
}

export interface IapDeps {
  db: SqlDatabase;
  credits: CreditService;
  apple?: AppleIapConfig;
  google?: GooglePlayConfig;
  pricing?: Pricing;
  now?: () => number;
  verifyApple?: (input: {
    transactionId: string;
    productId: string;
  }) => Promise<AppleVerifyOutcome>;
  verifyGoogle?: (input: {
    productId: string;
    purchaseToken: string;
    orderId?: string;
  }) => Promise<GoogleVerifyOutcome>;
  /** Test hook standing in for the App Store Server API lookup used by refund notifications. */
  lookupApple?: (transactionId: string) => Promise<AppleLookupOutcome>;
}

interface PurchaseRow {
  id: string;
  /** Null once the buyer deleted their account; the purchase itself is kept. */
  user_id: string | null;
  pack_id: string;
  credits: number;
  status: 'fulfilled' | 'refunded';
}

export class IapService {
  private readonly pricing: Pricing;
  private readonly now: () => number;

  constructor(private readonly d: IapDeps) {
    this.pricing = d.pricing ?? PRICING;
    this.now = d.now ?? Date.now;
  }

  private iso() {
    return new Date(this.now()).toISOString();
  }

  catalog(): IapCatalogResponse {
    return {
      packs: this.pricing.packs,
      configured: {
        ios: Boolean(this.d.apple || this.d.verifyApple),
        android: Boolean(this.d.google || this.d.verifyGoogle),
      },
    };
  }

  /**
   * Verifies a store receipt/token with Apple or Google and fulfills credits idempotently.
   * Re-submitting the same transaction for the same user succeeds with `alreadyFulfilled: true`
   * without adding credits again; re-submitting another user's transaction returns 409.
   */
  async verifyAndFulfill(userId: string, req: IapVerifyRequest): Promise<IapVerifyResponse> {
    const pack = findPackByProductId(req.productId, this.pricing);
    if (!pack) throw new IapError('UNKNOWN_PRODUCT', 400);

    const outcome = await this.verifyWithStore(req);
    if (!outcome.ok) {
      if (outcome.code === 'TEST_PURCHASE_REJECTED') throw new IapError('INVALID_RECEIPT', 403);
      const status =
        outcome.code === 'PURCHASE_NOT_COMPLETED'
          ? 409
          : outcome.code === 'VERIFICATION_UNAVAILABLE'
            ? 502
            : 400;
      throw new IapError(outcome.code, status);
    }

    const verified = outcome.purchase;
    if (verified.productId !== pack.productId) {
      throw new IapError('INVALID_RECEIPT', 400);
    }

    const token = verified.purchaseToken ?? null;
    const existing = await this.findExisting(req.platform, verified.storeTransactionId, token);
    if (existing) return this.replayExisting(existing, userId);

    const purchaseId = crypto.randomUUID();
    let insertedChanges: number;
    try {
      const inserted = await this.d.db
        .prepare(
          `INSERT INTO iap_purchases (
             id, user_id, platform, environment, store_transaction_id, product_id, pack_id,
             credits, price_usd, currency, price_minor, status, purchase_token, created_at
           ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 'fulfilled', ?12, ?13)
           ON CONFLICT DO NOTHING`,
        )
        .bind(
          purchaseId,
          userId,
          req.platform,
          verified.environment,
          verified.storeTransactionId,
          pack.productId,
          pack.id,
          pack.credits,
          pack.usd,
          verified.currency ?? null,
          verified.priceMinor ?? null,
          token,
          this.iso(),
        )
        .run();
      insertedChanges = inserted.meta.changes;
    } catch (err) {
      // A unique index on the purchase token may raise instead of being ignored.
      const raced = await this.findExisting(req.platform, verified.storeTransactionId, token);
      if (!raced) throw err;
      insertedChanges = 0;
    }

    if (insertedChanges !== 1) {
      // Concurrent retry won the race: re-read and answer idempotently.
      const raced = await this.findExisting(req.platform, verified.storeTransactionId, token);
      if (!raced) throw new IapError('VERIFICATION_UNAVAILABLE', 502);
      return this.replayExisting(raced, userId);
    }

    const credited = await this.d.credits.creditPurchase(userId, pack.credits, purchaseId);
    return {
      purchaseId,
      packId: pack.id,
      creditsAdded: credited.added ? pack.credits : 0,
      balance: credited.balance,
      alreadyFulfilled: !credited.added,
    };
  }

  /**
   * A transaction that was already redeemed. Another user (or a re-registered account after the
   * buyer deleted theirs, which leaves user_id NULL) gets 409. The same user gets the idempotent
   * answer, and if an earlier attempt recorded the purchase but died before crediting the ledger,
   * the missing credit is added now (creditPurchase is idempotent per purchase id).
   */
  private async replayExisting(existing: PurchaseRow, userId: string): Promise<IapVerifyResponse> {
    if (existing.user_id !== userId) {
      throw new IapError('PURCHASE_OWNED_BY_OTHER', 409);
    }
    if (existing.status === 'fulfilled') {
      const credited = await this.d.credits.creditPurchase(userId, existing.credits, existing.id);
      if (credited.added) {
        return {
          purchaseId: existing.id,
          packId: existing.pack_id,
          creditsAdded: existing.credits,
          balance: credited.balance,
          alreadyFulfilled: false,
        };
      }
    }
    return {
      purchaseId: existing.id,
      packId: existing.pack_id,
      creditsAdded: 0,
      balance: await this.d.credits.balance(userId),
      alreadyFulfilled: true,
    };
  }

  /**
   * Handles a store refund / voided purchase webhook: marks the purchase refunded and
   * claws back up to its credit amount from the user's remaining balance (never below 0).
   *
   * The clawback is idempotent per refund cycle. If an earlier attempt marked the row refunded
   * but died before clawing back, a retry finishes the clawback instead of skipping it.
   */
  async handleRefund(
    platform: IapPlatform,
    ref: { storeTransactionId?: string; purchaseToken?: string },
  ): Promise<{ handled: boolean; deducted: number }> {
    const row = await this.findForRefund(platform, ref);
    if (!row) return { handled: false, deducted: 0 };
    const cycle = await this.refundCycle(row.id);

    if (row.status === 'fulfilled') {
      await this.d.db
        .prepare(
          `UPDATE iap_purchases SET status = 'refunded', refunded_at = ?1
           WHERE id = ?2 AND status = 'fulfilled'`,
        )
        .bind(this.iso(), row.id)
        .run();
    } else if (cycle.clawedThisCycle) {
      return { handled: false, deducted: 0 };
    }

    // The buyer deleted their account: nothing is left to claw back.
    if (!row.user_id) return { handled: row.status === 'fulfilled', deducted: 0 };
    const res = await this.d.credits.clawbackRefund(row.user_id, row.credits, cycle.refundRef);
    return { handled: true, deducted: res.deducted };
  }

  /**
   * Apple REFUND_REVERSED: Apple reversed an earlier refund, so the purchase is valid again.
   * Gives back exactly what that refund clawed back (once) and moves 'refunded' -> 'fulfilled'.
   */
  async handleRefundReversed(
    platform: IapPlatform,
    ref: { storeTransactionId?: string; purchaseToken?: string },
  ): Promise<{ handled: boolean; restored: number }> {
    const row = await this.findForRefund(platform, ref);
    if (!row || row.status !== 'refunded') return { handled: false, restored: 0 };
    const cycle = await this.refundCycle(row.id);

    let restored = 0;
    if (row.user_id && cycle.takenThisCycle > 0) {
      const grantRef = `${row.id}:refund_reversed:${cycle.reversals}`;
      const already = await this.d.db
        .prepare(`SELECT 1 AS yes FROM credit_ledger WHERE reason = 'grant' AND ref_id = ?1`)
        .bind(grantRef)
        .first<{ yes: number }>();
      if (!already) {
        await this.d.credits.grant(row.user_id, cycle.takenThisCycle, grantRef);
        restored = cycle.takenThisCycle;
      }
    }
    const updated = await this.d.db
      .prepare(
        `UPDATE iap_purchases SET status = 'fulfilled', refunded_at = NULL
         WHERE id = ?1 AND status = 'refunded'`,
      )
      .bind(row.id)
      .run();
    return { handled: updated.meta.changes === 1 || restored > 0, restored };
  }

  /**
   * Refund cycles: the first refund of a purchase is ledger ref = purchase id, later ones (after a
   * REFUND_REVERSED) are "<purchase id>:refund:<n>", so each real refund claws back once while
   * webhook retries stay idempotent.
   */
  private async refundCycle(purchaseId: string) {
    const reversals =
      (
        await this.d.db
          .prepare(
            `SELECT COUNT(*) AS n FROM credit_ledger
             WHERE reason = 'grant' AND ref_id LIKE ?1`,
          )
          .bind(`${purchaseId}:refund_reversed:%`)
          .first<{ n: number }>()
      )?.n ?? 0;
    const refundRef = reversals === 0 ? purchaseId : `${purchaseId}:refund:${reversals}`;
    const line = await this.d.db
      .prepare(`SELECT -delta AS taken FROM credit_ledger WHERE reason = 'refund' AND ref_id = ?1`)
      .bind(refundRef)
      .first<{ taken: number }>();
    return {
      reversals,
      refundRef,
      clawedThisCycle: Boolean(line),
      takenThisCycle: line?.taken ?? 0,
    };
  }

  /**
   * Asks Apple whether a transaction is really refunded/revoked (or not, for REFUND_REVERSED).
   * The notification payload itself is never trusted for this.
   */
  async confirmAppleRevocation(
    transactionId: string,
  ): Promise<
    { ok: true; revoked: boolean } | { ok: false; status: 401 | 502 | 503; code: string }
  > {
    let lookup: AppleLookupOutcome;
    if (this.d.lookupApple) {
      lookup = await this.d.lookupApple(transactionId);
    } else if (this.d.apple) {
      lookup = await lookupAppleTransaction(transactionId, this.d.apple);
    } else {
      return { ok: false, status: 503, code: 'IAP_NOT_CONFIGURED' };
    }
    if (!lookup.ok) {
      return lookup.code === 'NOT_FOUND'
        ? { ok: false, status: 401, code: 'UNVERIFIED_NOTIFICATION' }
        : { ok: false, status: 502, code: 'VERIFICATION_UNAVAILABLE' };
    }
    return { ok: true, revoked: lookup.transaction.revoked };
  }

  private async findForRefund(
    platform: IapPlatform,
    ref: { storeTransactionId?: string; purchaseToken?: string },
  ) {
    let row = ref.storeTransactionId
      ? await this.findByStoreTransaction(platform, ref.storeTransactionId)
      : null;
    if (!row && ref.purchaseToken)
      row = await this.findByPurchaseToken(platform, ref.purchaseToken);
    return row;
  }

  private async verifyWithStore(
    req: IapVerifyRequest,
  ): Promise<AppleVerifyOutcome | GoogleVerifyOutcome> {
    if (req.platform === 'ios') {
      if (this.d.verifyApple) {
        return this.d.verifyApple({ transactionId: req.transactionId, productId: req.productId });
      }
      if (!this.d.apple) throw new IapError('IAP_NOT_CONFIGURED', 503);
      return verifyAppleTransaction(
        { transactionId: req.transactionId, productId: req.productId },
        this.d.apple,
      );
    }
    if (this.d.verifyGoogle) {
      return this.d.verifyGoogle({
        productId: req.productId,
        purchaseToken: req.purchaseToken,
        orderId: req.orderId,
      });
    }
    if (!this.d.google) throw new IapError('IAP_NOT_CONFIGURED', 503);
    return verifyGooglePurchase(
      { productId: req.productId, purchaseToken: req.purchaseToken, orderId: req.orderId },
      this.d.google,
    );
  }

  /** Finds a redeemed purchase by its store transaction id or, failing that, its purchase token. */
  private async findExisting(
    platform: IapPlatform,
    storeTransactionId: string,
    purchaseToken: string | null,
  ) {
    const byId = await this.findByStoreTransaction(platform, storeTransactionId);
    if (byId || !purchaseToken) return byId;
    return this.findByPurchaseToken(platform, purchaseToken);
  }

  private findByStoreTransaction(platform: IapPlatform, storeTransactionId: string) {
    return this.d.db
      .prepare(
        'SELECT id, user_id, pack_id, credits, status FROM iap_purchases WHERE platform = ?1 AND store_transaction_id = ?2',
      )
      .bind(platform, storeTransactionId)
      .first<PurchaseRow>();
  }

  private findByPurchaseToken(platform: IapPlatform, purchaseToken: string) {
    return this.d.db
      .prepare(
        'SELECT id, user_id, pack_id, credits, status FROM iap_purchases WHERE platform = ?1 AND purchase_token = ?2',
      )
      .bind(platform, purchaseToken)
      .first<PurchaseRow>();
  }
}
