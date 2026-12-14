import type { CostSource, ProviderId, TextProviderId } from './types';

/*
 * The spend ledger and the budget (decision 3, 14 December 2026).
 * Every paid media request is written here BEFORE it is sent, in one step that also checks the
 * limits, so two requests at the same time cannot both slip under a limit. The line stays
 * "reserved" until the job ends: "spent" when it may have been charged, "released" when it was
 * not (Higgsfield does not charge failed, moderated or canceled-in-queue requests). Text calls
 * (the scenario writer) are recorded as spent, outside every limit.
 */

export type SpendProvider = ProviderId | TextProviderId;
export type SpendStatus = 'reserved' | 'spent' | 'released';

export interface BudgetLimits {
  /** Most USD each media provider may spend in total. A provider not listed cannot be used. */
  totalUsd: Partial<Record<ProviderId, number>>;
  /** Most USD one experiment (a named group of requests) may spend, all providers together. */
  perExperimentUsd: number;
}

export interface SpendLine {
  id: string;
  provider: SpendProvider;
  modelId: string;
  experiment: string;
  jobId?: string;
  usd: number;
  costSource: CostSource;
  createdAt: string;
}

export interface SpendCounts {
  /** Counted USD (reserved and spent) of the provider, against its total. */
  providerUsd: number;
  /** Counted USD of the experiment, against the per-experiment limit. */
  experimentUsd: number;
}

export interface SpendSummary {
  providers: Array<{
    provider: SpendProvider;
    capped: boolean;
    reservedUsd: number;
    spentUsd: number;
    releasedUsd: number;
    lines: number;
  }>;
  experiments: Array<{ experiment: string; countedUsd: number; lines: number }>;
}

export interface SpendLedger {
  /**
   * Writes a reserved, capped line only if the provider's total and the experiment both stay
   * within their limits with it. One atomic step; false means nothing was written.
   */
  reserve(
    line: SpendLine,
    limits: { providerUsd: number; experimentUsd: number },
  ): Promise<boolean>;
  /** Writes a spent line outside every limit (text). */
  record(line: SpendLine): Promise<void>;
  /** Ends a reservation. Only a reserved line changes; settling twice changes nothing. */
  settle(id: string, status: 'spent' | 'released', at: string): Promise<void>;
  counts(provider: SpendProvider, experiment: string): Promise<SpendCounts>;
  summary(): Promise<SpendSummary>;
}

/** Money is kept in millionths of a dollar, so sums never drift. */
export const toMicros = (usd: number) => Math.round(usd * 1_000_000);
export const fromMicros = (micros: number) => micros / 1_000_000;

interface StoredLine extends SpendLine {
  capped: boolean;
  status: SpendStatus;
  micros: number;
}

/** For tests and local runs. Same rules as the SQL ledger. */
export class MemorySpendLedger implements SpendLedger {
  private readonly lines: StoredLine[] = [];

  async reserve(line: SpendLine, limits: { providerUsd: number; experimentUsd: number }) {
    const micros = toMicros(line.usd);
    const counted = this.countMicros(line.provider, line.experiment);
    if (counted.provider + micros > toMicros(limits.providerUsd)) return false;
    if (counted.experiment + micros > toMicros(limits.experimentUsd)) return false;
    this.lines.push({ ...line, capped: true, status: 'reserved', micros });
    return true;
  }

  async record(line: SpendLine) {
    this.lines.push({ ...line, capped: false, status: 'spent', micros: toMicros(line.usd) });
  }

  async settle(id: string, status: 'spent' | 'released') {
    const line = this.lines.find((l) => l.id === id && l.status === 'reserved');
    if (line) line.status = status;
  }

  async counts(provider: SpendProvider, experiment: string) {
    const counted = this.countMicros(provider, experiment);
    return {
      providerUsd: fromMicros(counted.provider),
      experimentUsd: fromMicros(counted.experiment),
    };
  }

  async summary(): Promise<SpendSummary> {
    const providers = new Map<string, SpendSummary['providers'][number]>();
    const experiments = new Map<string, SpendSummary['experiments'][number]>();
    for (const line of this.lines) {
      const key = `${line.provider}:${line.capped}`;
      const p = providers.get(key) ?? {
        provider: line.provider,
        capped: line.capped,
        reservedUsd: 0,
        spentUsd: 0,
        releasedUsd: 0,
        lines: 0,
      };
      const field = `${line.status}Usd` as const;
      p[field] = fromMicros(toMicros(p[field]) + line.micros);
      p.lines += 1;
      providers.set(key, p);
      const e = experiments.get(line.experiment) ?? {
        experiment: line.experiment,
        countedUsd: 0,
        lines: 0,
      };
      if (line.status !== 'released')
        e.countedUsd = fromMicros(toMicros(e.countedUsd) + line.micros);
      e.lines += 1;
      experiments.set(line.experiment, e);
    }
    return { providers: [...providers.values()], experiments: [...experiments.values()] };
  }

  private countMicros(provider: SpendProvider, experiment: string) {
    const counted = this.lines.filter((l) => l.capped && l.status !== 'released');
    const sum = (lines: StoredLine[]) => lines.reduce((total, l) => total + l.micros, 0);
    return {
      provider: sum(counted.filter((l) => l.provider === provider)),
      experiment: sum(counted.filter((l) => l.experiment === experiment)),
    };
  }
}

/** The part of Cloudflare D1's API the SQL stores use. D1Database fits it. */
export interface SqlStatement {
  bind(...values: unknown[]): SqlStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
}
export interface SqlDatabase {
  prepare(query: string): SqlStatement;
}

const COUNTED = "capped = 1 AND status <> 'released'";

/** The ledger in D1 (table provider_spend, migration 0002). */
export class SqlSpendLedger implements SpendLedger {
  constructor(private readonly db: SqlDatabase) {}

  async reserve(line: SpendLine, limits: { providerUsd: number; experimentUsd: number }) {
    const result = await this.db
      .prepare(
        `INSERT INTO provider_spend
           (id, provider, model_id, experiment, job_id, usd_micros, cost_source, capped, status, created_at, updated_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, 'reserved', ?8, ?8
         WHERE (SELECT COALESCE(SUM(usd_micros), 0) FROM provider_spend WHERE ${COUNTED} AND provider = ?2) + ?6 <= ?9
           AND (SELECT COALESCE(SUM(usd_micros), 0) FROM provider_spend WHERE ${COUNTED} AND experiment = ?4) + ?6 <= ?10`,
      )
      .bind(
        line.id,
        line.provider,
        line.modelId,
        line.experiment,
        line.jobId ?? null,
        toMicros(line.usd),
        line.costSource,
        line.createdAt,
        toMicros(limits.providerUsd),
        toMicros(limits.experimentUsd),
      )
      .run();
    return result.meta.changes === 1;
  }

  async record(line: SpendLine) {
    await this.db
      .prepare(
        `INSERT INTO provider_spend
           (id, provider, model_id, experiment, job_id, usd_micros, cost_source, capped, status, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, 'spent', ?8, ?8)`,
      )
      .bind(
        line.id,
        line.provider,
        line.modelId,
        line.experiment,
        line.jobId ?? null,
        toMicros(line.usd),
        line.costSource,
        line.createdAt,
      )
      .run();
  }

  async settle(id: string, status: 'spent' | 'released', at: string) {
    await this.db
      .prepare(
        "UPDATE provider_spend SET status = ?2, updated_at = ?3 WHERE id = ?1 AND status = 'reserved'",
      )
      .bind(id, status, at)
      .run();
  }

  async counts(provider: SpendProvider, experiment: string) {
    const row = await this.db
      .prepare(
        `SELECT
           (SELECT COALESCE(SUM(usd_micros), 0) FROM provider_spend WHERE ${COUNTED} AND provider = ?1) AS provider_micros,
           (SELECT COALESCE(SUM(usd_micros), 0) FROM provider_spend WHERE ${COUNTED} AND experiment = ?2) AS experiment_micros`,
      )
      .bind(provider, experiment)
      .first<{ provider_micros: number; experiment_micros: number }>();
    return {
      providerUsd: fromMicros(Number(row?.provider_micros ?? 0)),
      experimentUsd: fromMicros(Number(row?.experiment_micros ?? 0)),
    };
  }

  async summary(): Promise<SpendSummary> {
    const byProvider = await this.db
      .prepare(
        `SELECT provider, capped, status, COUNT(*) AS lines, SUM(usd_micros) AS micros
         FROM provider_spend GROUP BY provider, capped, status ORDER BY provider`,
      )
      .all<{
        provider: SpendProvider;
        capped: number;
        status: SpendStatus;
        lines: number;
        micros: number;
      }>();
    const providers = new Map<string, SpendSummary['providers'][number]>();
    for (const row of byProvider.results) {
      const key = `${row.provider}:${row.capped}`;
      const p = providers.get(key) ?? {
        provider: row.provider,
        capped: row.capped === 1,
        reservedUsd: 0,
        spentUsd: 0,
        releasedUsd: 0,
        lines: 0,
      };
      p[`${row.status}Usd` as const] = fromMicros(Number(row.micros));
      p.lines += Number(row.lines);
      providers.set(key, p);
    }
    const byExperiment = await this.db
      .prepare(
        `SELECT experiment, COUNT(*) AS lines,
           SUM(CASE WHEN status <> 'released' THEN usd_micros ELSE 0 END) AS micros
         FROM provider_spend GROUP BY experiment ORDER BY MIN(created_at)`,
      )
      .all<{ experiment: string; lines: number; micros: number }>();
    return {
      providers: [...providers.values()],
      experiments: byExperiment.results.map((row) => ({
        experiment: row.experiment,
        countedUsd: fromMicros(Number(row.micros)),
        lines: Number(row.lines),
      })),
    };
  }
}
