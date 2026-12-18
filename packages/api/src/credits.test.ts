import { describe, expect, it } from 'vitest';
import {
  creditsForUsd,
  findPackById,
  findPackByProductId,
  maxProviderCostPerCreditUsd,
  packMarginAnalysis,
  PRICING,
  scenarioCredits,
} from './credits';

describe('pricing & store margin math', () => {
  it('bounds worst-case provider cost per credit to creditUsd / markup ($0.05)', () => {
    expect(maxProviderCostPerCreditUsd(PRICING)).toBeCloseTo(0.05, 6);
    // 15s fast video ($0.739) -> 15 credits -> $0.04927/credit <= $0.05
    expect(creditsForUsd(0.739)).toBe(15);
    expect(0.739 / creditsForUsd(0.739)).toBeLessThanOrEqual(0.05);
    // 15s best video ($1.133) -> 23 credits -> $0.04926/credit <= $0.05
    expect(creditsForUsd(1.133)).toBe(23);
    expect(1.133 / creditsForUsd(1.133)).toBeLessThanOrEqual(0.05);
    // Ready scenario ($0.0445) -> 1 credit
    expect(scenarioCredits(0.0445)).toBe(1);
  });

  it('has unique pack IDs and store product IDs matching com.nasaq.studio', () => {
    const ids = new Set(PRICING.packs.map((p) => p.id));
    const skus = new Set(PRICING.packs.map((p) => p.productId));
    expect(ids.size).toBe(PRICING.packs.length);
    expect(skus.size).toBe(PRICING.packs.length);
    for (const pack of PRICING.packs) {
      expect(pack.productId).toMatch(/^com\.nasaq\.studio\.credits\.\d+$/);
      expect(findPackById(pack.id)).toEqual(pack);
      expect(findPackByProductId(pack.productId)).toEqual(pack);
    }
  });

  it('keeps every pack strongly profitable under both 15% and 30% store fees at worst-case AI cost', () => {
    for (const pack of PRICING.packs) {
      const m15 = packMarginAnalysis(pack, 0.15);
      const m30 = packMarginAnalysis(pack, 0.3);
      // After 15% Small Business Program fee: at least 50% net margin on net payout
      expect(m15.netProfitUsd).toBeGreaterThan(0);
      expect(m15.netMarginPct).toBeGreaterThanOrEqual(50);
      // After 30% standard store fee: at least 40% net margin on net payout
      expect(m30.netProfitUsd).toBeGreaterThan(0);
      expect(m30.netMarginPct).toBeGreaterThanOrEqual(40);
    }
  });

  it('offers progressive volume discount on larger credit packs', () => {
    const perCredit = PRICING.packs.map((p) => p.usd / p.credits);
    for (let i = 1; i < perCredit.length; i++) {
      expect(perCredit[i]!).toBeLessThan(perCredit[i - 1]!);
    }
  });
});
