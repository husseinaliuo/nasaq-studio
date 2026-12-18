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
import { verifyAppleTransaction, type AppleIapConfig, type AppleVerifyOutcome } from './apple';
import { verifyGooglePurchase, type GooglePlayConfig, type GoogleVerifyOutcome } from './google';

export class IapError extends Error {
  constructor(
    readonly code: IapErrorCode,
    readonly status: 400 | 409 | 502 | 503,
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
}

interface PurchaseRow {
  id: string;
  user_id: string;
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

    const existing = await this.findByStoreTransaction(req.platform, verified.storeTransactionId);
    if (existing) {
      if (existing.user_id !== userId) {
        throw new IapError('PURCHASE_OWNED_BY_OTHER', 409);
      }
      return {
        purchaseId: existing.id,
        packId: existing.pack_id,
        creditsAdded: 0,
        balance: await this.d.credits.balance(userId),
        alreadyFulfilled: true,
      };
    }

    const purchaseId = crypto.randomUUID();
    const inserted = await this.d.db
      .prepare(
        `INSERT INTO iap_purchases (
           id, user_id, platform, environment, store_transaction_id, product_id, pack_id,
           credits, price_usd, currency, price_minor, status, purchase_token, created_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 'fulfilled', ?12, ?13)
         ON CONFLICT (platform, store_transaction_id) DO NOTHING`,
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
        verified.purchaseToken ?? null,
        this.iso(),
      )
      .run();

    if (inserted.meta.changes !== 1) {
      // Concurrent retry won the race: re-read and return idempotently.
      const raced = await this.findByStoreTransaction(req.platform, verified.storeTransactionId);
      if (!raced) throw new IapError('VERIFICATION_UNAVAILABLE', 502);
      if (raced.user_id !== userId) throw new IapError('PURCHASE_OWNED_BY_OTHER', 409);
      return {
        purchaseId: raced.id,
        packId: raced.pack_id,
        creditsAdded: 0,
        balance: await this.d.credits.balance(userId),
        alreadyFulfilled: true,
      };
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
   * Handles a store refund / voided purchase webhook: marks the purchase refunded and
   * claws back up to its credit amount from the user's remaining balance (never below 0).
   */
  async handleRefund(
    platform: IapPlatform,
    ref: { storeTransactionId?: string; purchaseToken?: string },
  ): Promise<{ handled: boolean; deducted: number }> {
    const row = ref.storeTransactionId
      ? await this.findByStoreTransaction(platform, ref.storeTransactionId)
      : ref.purchaseToken
        ? await this.findByPurchaseToken(platform, ref.purchaseToken)
        : null;
    if (!row || row.status === 'refunded') {
      return { handled: false, deducted: 0 };
    }
    await this.d.db
      .prepare(`UPDATE iap_purchases SET status = 'refunded', refunded_at = ?1 WHERE id = ?2`)
      .bind(this.iso(), row.id)
      .run();
    const res = await this.d.credits.clawbackRefund(row.user_id, row.credits, row.id);
    return { handled: true, deducted: res.deducted };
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
