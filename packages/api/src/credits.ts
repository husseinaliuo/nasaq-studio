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
  /** Scenarios one user may have written in 24 hours (each costs a few cents of Claude). */
  scenarioDailyLimit: number;
}

/** The provisional prices from pricing.json. Changing them is a change to that file only. */
export const PRICING: Pricing = {
  creditUsd: pricingFile.creditUsd,
  trialCredits: pricingFile.trialCredits,
  packs: pricingFile.packs,
  markup: pricingFile.markup,
  tiers: pricingFile.tiers as Pricing['tiers'],
  imageModel: pricingFile.imageModel,
  scenarioDailyLimit: pricingFile.scenarioDailyLimit,
};

/** Why a line is in the ledger. */
export const LEDGER_REASONS = ['trial', 'hold', 'settle', 'release'] as const;
export type LedgerReason = (typeof LEDGER_REASONS)[number];

export interface LedgerEntry {
  id: string;
  /** Credits added (positive) or taken (negative). */
  delta: number;
  reason: LedgerReason;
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
