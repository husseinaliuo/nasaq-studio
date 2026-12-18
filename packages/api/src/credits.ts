/** Credits (/api/credits) and In-App Purchases (/api/iap): balance, packs, and history. */
import pricingFile from './pricing.json';

export type CreditPackBadge = 'popular' | 'bestValue';

export interface CreditPack {
  id: string;
  /** Store SKU / Product ID registered in App Store Connect and Google Play Console. */
  productId: string;
  credits: number;
  /** Reference USD price tier (matches Apple/Google standard price tiers). */
  usd: number;
  badge?: CreditPackBadge;
}

export interface Pricing {
  /** What one credit is worth to the user, in US dollars. */
  creditUsd: number;
  /** Credits given once per phone number, after it is confirmed. */
  trialCredits: number;
  /** Credit packs, sold as consumable in-app purchases on Apple App Store and Google Play. */
  packs: CreditPack[];
  /** Credits = ceil(model cost × markup / creditUsd). */
  markup: number;
  /** The two quality choices shown before generating: which video model and resolution. */
  tiers: { id: 'fast' | 'best'; videoModel: string; resolution: '480p' | '720p' | '1080p' }[];
  /** The model that makes each shot's first frame. */
  imageModel: string;
  /** The model that draws the first frame when the user gave photos of their characters. */
  photoImageModel: string;
  /** Scenarios one user may have written in 24 hours (each costs a few cents of Claude). */
  scenarioDailyLimit: number;
  /**
   * Credits held before the writer starts on a ready-made scenario, and the most it is charged.
   * The charge itself is the writer's real cost × markup (his decision, 15 Dec 2026).
   */
  scenarioHoldCredits: number;
}

/** The pricing table from pricing.json. Changing numbers is a change to that file only. */
export const PRICING: Pricing = {
  creditUsd: pricingFile.creditUsd,
  trialCredits: pricingFile.trialCredits,
  packs: pricingFile.packs as CreditPack[],
  markup: pricingFile.markup,
  tiers: pricingFile.tiers as Pricing['tiers'],
  imageModel: pricingFile.imageModel,
  photoImageModel: pricingFile.photoImageModel,
  scenarioDailyLimit: pricingFile.scenarioDailyLimit,
  scenarioHoldCredits: pricingFile.scenarioHoldCredits,
};

/** Credits for a model cost in USD, rounded up so the user never pays less than cost × markup. */
export function creditsForUsd(costUsd: number, pricing: Pricing = PRICING): number {
  // The small offset keeps a whole result (3.0000000001) from rounding up to the next credit.
  return Math.ceil((costUsd * pricing.markup) / pricing.creditUsd - 1e-9);
}

/** What a ready-made scenario is charged: its real cost × markup, at least 1, at most the hold. */
export function scenarioCredits(costUsd: number, pricing: Pricing = PRICING): number {
  return Math.min(pricing.scenarioHoldCredits, Math.max(1, creditsForUsd(costUsd, pricing)));
}

/** Worst-case provider USD cost per credit guaranteed by creditsForUsd rounding. */
export function maxProviderCostPerCreditUsd(pricing: Pricing = PRICING): number {
  return pricing.creditUsd / pricing.markup;
}

export function findPackById(id: string, pricing: Pricing = PRICING): CreditPack | undefined {
  return pricing.packs.find((p) => p.id === id);
}

export function findPackByProductId(
  productId: string,
  pricing: Pricing = PRICING,
): CreditPack | undefined {
  return pricing.packs.find((p) => p.productId === productId);
}

export interface PackMargin {
  grossUsd: number;
  storeFeeUsd: number;
  netRevenueUsd: number;
  maxAiCostUsd: number;
  netProfitUsd: number;
  /** Profit as a percentage of net store payout (0..100). */
  netMarginPct: number;
  /** Profit as a percentage of gross retail price (0..100). */
  grossMarginPct: number;
}

/** Computes exact store payout and worst-case net profit margin for a credit pack. */
export function packMarginAnalysis(
  pack: CreditPack,
  storeFeeRate: number,
  costPerCreditUsd: number = maxProviderCostPerCreditUsd(PRICING),
): PackMargin {
  const grossUsd = pack.usd;
  const storeFeeUsd = grossUsd * storeFeeRate;
  const netRevenueUsd = grossUsd - storeFeeUsd;
  const maxAiCostUsd = pack.credits * costPerCreditUsd;
  const netProfitUsd = netRevenueUsd - maxAiCostUsd;
  return {
    grossUsd,
    storeFeeUsd,
    netRevenueUsd,
    maxAiCostUsd,
    netProfitUsd,
    netMarginPct: netRevenueUsd > 0 ? (netProfitUsd / netRevenueUsd) * 100 : 0,
    grossMarginPct: grossUsd > 0 ? (netProfitUsd / grossUsd) * 100 : 0,
  };
}

/** The most credits an admin can add in one go: a typo can't add a fortune. */
export const GRANT_MAX_CREDITS = 10_000;

/** Why a line is in the ledger. */
/** grant: credits a team admin added by hand (owner, 16 Dec 2026). */
/** purchase: credits bought through Apple App Store or Google Play IAP. */
/** refund: unused credits clawed back when a store refunds a purchase. */
export const LEDGER_REASONS = [
  'trial',
  'hold',
  'settle',
  'release',
  'grant',
  'purchase',
  'refund',
] as const;
export type LedgerReason = (typeof LEDGER_REASONS)[number];

export const LEDGER_ITEMS = ['video', 'scenario', 'pack'] as const;
export type LedgerItem = (typeof LEDGER_ITEMS)[number];

export interface LedgerEntry {
  id: string;
  /** Credits added (positive) or taken (negative). */
  delta: number;
  reason: LedgerReason;
  /** What the credits were for: a video, a scenario, or a purchased credit pack. */
  item: LedgerItem;
  balanceAfter: number;
  /** ISO 8601, UTC. */
  createdAt: string;
}

export interface CreditsResponse {
  balance: number;
  /** Newest first. */
  history: LedgerEntry[];
}

/** The most history lines the API returns at once. */
export const HISTORY_LIMIT = 50;

export type IapPlatform = 'ios' | 'android';

export interface IapCatalogResponse {
  packs: CreditPack[];
  /** Whether backend store verification credentials are configured for each platform. */
  configured: { ios: boolean; android: boolean };
}

export type IapVerifyRequest =
  | {
      platform: 'ios';
      productId: string;
      transactionId: string;
      signedTransactionInfo?: string;
    }
  | {
      platform: 'android';
      productId: string;
      purchaseToken: string;
      orderId?: string;
    };

export interface IapVerifyResponse {
  purchaseId: string;
  packId: string;
  creditsAdded: number;
  balance: number;
  alreadyFulfilled: boolean;
}

export const IAP_ERROR_CODES = [
  'IAP_NOT_CONFIGURED',
  'UNKNOWN_PRODUCT',
  'INVALID_RECEIPT',
  'PURCHASE_NOT_COMPLETED',
  'PURCHASE_OWNED_BY_OTHER',
  'VERIFICATION_UNAVAILABLE',
] as const;
export type IapErrorCode = (typeof IAP_ERROR_CODES)[number];

export function isIapErrorCode(code: unknown): code is IapErrorCode {
  return typeof code === 'string' && (IAP_ERROR_CODES as readonly string[]).includes(code);
}
