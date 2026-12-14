import {
  Gateway,
  MODELS,
  SqlJobStore,
  SqlSpendLedger,
  TEXT_MODELS,
  anthropicProvider,
  higgsfieldProvider,
  type BudgetLimits,
  type SqlDatabase,
} from '@nasaq/gateway';
import type { Secrets } from './security';

/**
 * Decision 3 (the owner, 14 December 2026): real tests spend at most 15 USD on Higgsfield in all
 * (the balance of its API account) and at most 2 USD per test ("experiment"). fal has no budget,
 * so the gateway never uses it for paid work. Anthropic (the scenario writer) is recorded in the
 * same ledger and never capped. Changing a number here takes a pull request.
 */
export const BUDGET: BudgetLimits = { totalUsd: { higgsfield: 15 }, perExperimentUsd: 2 };

/** D1 speaks the SQL interface the gateway's stores use. */
export const sql = (env: Env): SqlDatabase => env.DB as unknown as SqlDatabase;

/** The gateway of the staging tools: jobs and spend in D1, under the budget above. */
export function stagingGateway(env: Env & Secrets): Gateway {
  const db = sql(env);
  return new Gateway({
    models: MODELS,
    providers: env.HF_API_KEY ? { higgsfield: higgsfieldProvider({ apiKey: env.HF_API_KEY }) } : {},
    store: new SqlJobStore(db),
    textModels: TEXT_MODELS,
    textProviders: env.ANTHROPIC_API_KEY
      ? { anthropic: anthropicProvider({ apiKey: env.ANTHROPIC_API_KEY }) }
      : {},
    budget: { ledger: new SqlSpendLedger(db), limits: BUDGET },
  });
}

/** What has been spent, by provider and test, and what is left of the Higgsfield budget. */
export async function spendView(env: Env) {
  const summary = await new SqlSpendLedger(sql(env)).summary();
  const higgsfield = summary.providers.find((p) => p.provider === 'higgsfield' && p.capped);
  const used = (higgsfield?.reservedUsd ?? 0) + (higgsfield?.spentUsd ?? 0);
  const total = BUDGET.totalUsd.higgsfield ?? 0;
  const round = (usd: number) => Math.round(usd * 1e6) / 1e6;
  return {
    limits: BUDGET,
    higgsfield: { usedUsd: round(used), leftUsd: round(total - used), totalUsd: total },
    ...summary,
  };
}
