/** Credits (/api/credits): the balance and its history, for the server and clients. */
import pricingFile from './pricing.json';

export interface Pricing {
  /** What one credit is worth to the user, in US dollars. */
  creditUsd: number;
  /** Credits given once per phone number, after it is confirmed. */
  trialCredits: number;
  /** Credit packs, sold in the stores later (in-app purchase). */
  packs: { id: string; credits: number }[];
  /** Credits = ceil(model cost × markup / creditUsd). Provisional until the owner confirms. */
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

/** The provisional prices from pricing.json. Changing them is a change to that file only. */
export const PRICING: Pricing = {
  creditUsd: pricingFile.creditUsd,
  trialCredits: pricingFile.trialCredits,
  packs: pricingFile.packs,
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

/** The most credits an admin can add in one go: a typo can't add a fortune. */
export const GRANT_MAX_CREDITS = 10_000;

/** Why a line is in the ledger. */
/** grant: credits a team admin added by hand (owner, 16 Dec 2026). */
export const LEDGER_REASONS = ['trial', 'hold', 'settle', 'release', 'grant'] as const;
export type LedgerReason = (typeof LEDGER_REASONS)[number];

export const LEDGER_ITEMS = ['video', 'scenario'] as const;
export type LedgerItem = (typeof LEDGER_ITEMS)[number];

export interface LedgerEntry {
  id: string;
  /** Credits added (positive) or taken (negative). */
  delta: number;
  reason: LedgerReason;
  /** What the credits were for: a video, or a scenario written for the user. */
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
