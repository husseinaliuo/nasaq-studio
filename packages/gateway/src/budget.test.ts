import { describe, expect, it } from 'vitest';
import { MemorySpendLedger, SqlSpendLedger, type SpendLedger, type SpendLine } from './budget';
import { SqlJobStore } from './sql-store';
import { appMigrations, sqliteDatabase } from './testing';
import type { JobRecord } from './types';

// The SQL ledger runs the app's real D1 migrations on SQLite in memory, so these tests check the
// same SQL that runs on Cloudflare D1. Both ledgers must keep the same rules.
const ledgers: Array<[string, () => Promise<SpendLedger>]> = [
  ['in memory', async () => new MemorySpendLedger()],
  ['in SQL (D1)', async () => new SqlSpendLedger(await sqliteDatabase(await appMigrations()))],
];

let n = 0;
const line = (usd: number, more: Partial<SpendLine> = {}): SpendLine => ({
  id: `spend:${++n}`,
  provider: 'higgsfield',
  modelId: 'hf-seedance-2.5-i2v',
  experiment: '0.7-a',
  usd,
  costSource: 'provider_rate',
  createdAt: '2026-12-14T12:00:00.000Z',
  ...more,
});
const limits = { providerUsd: 15, experimentUsd: 2 };

describe.each(ledgers)('the spend ledger %s', (_name, make) => {
  it('takes a request only while it fits both the provider total and the experiment', async () => {
    const ledger = await make();
    for (let i = 0; i < 4; i += 1) expect(await ledger.reserve(line(0.4708), limits)).toBe(true);
    // A fifth shot would bring the experiment to 2.354 of 2 USD.
    expect(await ledger.reserve(line(0.4708), limits)).toBe(false);
    expect(await ledger.counts('higgsfield', '0.7-a')).toEqual({
      providerUsd: 1.8832,
      experimentUsd: 1.8832,
    });
    // Another experiment still fits.
    expect(await ledger.reserve(line(0.4708, { experiment: '0.7-b' }), limits)).toBe(true);
  });

  it('allows exactly the limit, and not a millionth more', async () => {
    const ledger = await make();
    expect(await ledger.reserve(line(2, { experiment: 'x' }), limits)).toBe(true);
    expect(await ledger.reserve(line(0.000001, { experiment: 'x' }), limits)).toBe(false);
  });

  it('stops at the provider total across experiments', async () => {
    const ledger = await make();
    for (let i = 0; i < 7; i += 1) {
      expect(await ledger.reserve(line(2, { experiment: `e${i}` }), limits)).toBe(true);
    }
    expect(await ledger.reserve(line(1, { experiment: 'e7' }), limits)).toBe(true);
    expect(await ledger.reserve(line(0.01, { experiment: 'e8' }), limits)).toBe(false);
    expect((await ledger.counts('higgsfield', 'e8')).providerUsd).toBe(15);
  });

  it('gives back what was not charged, and settles a line only once', async () => {
    const ledger = await make();
    const failed = line(2, { experiment: 'x' });
    expect(await ledger.reserve(failed, limits)).toBe(true);
    await ledger.settle(failed.id, 'released', '2026-12-14T12:05:00.000Z');
    await ledger.settle(failed.id, 'spent', '2026-12-14T12:06:00.000Z');
    expect(await ledger.counts('higgsfield', 'x')).toEqual({ providerUsd: 0, experimentUsd: 0 });
    expect(await ledger.reserve(line(2, { experiment: 'x' }), limits)).toBe(true);
  });

  it('records text outside every limit, and shows it in the summary', async () => {
    const ledger = await make();
    await ledger.record(
      line(0.26192, {
        provider: 'anthropic',
        modelId: 'anthropic-sonnet-5.5',
        experiment: '0.6',
        costSource: 'usage',
      }),
    );
    expect(await ledger.counts('anthropic', '0.6')).toEqual({ providerUsd: 0, experimentUsd: 0 });
    const kept = line(0.4708);
    await ledger.reserve(kept, limits);
    await ledger.settle(kept.id, 'spent', '2026-12-14T12:05:00.000Z');
    const summary = await ledger.summary();
    expect(summary.providers).toEqual(
      expect.arrayContaining([
        {
          provider: 'anthropic',
          capped: false,
          reservedUsd: 0,
          spentUsd: 0.26192,
          releasedUsd: 0,
          lines: 1,
        },
        {
          provider: 'higgsfield',
          capped: true,
          reservedUsd: 0,
          spentUsd: 0.4708,
          releasedUsd: 0,
          lines: 1,
        },
      ]),
    );
    expect(summary.experiments).toEqual([
      { experiment: '0.6', countedUsd: 0.26192, lines: 1 },
      { experiment: '0.7-a', countedUsd: 0.4708, lines: 1 },
    ]);
  });
});

describe('the D1 job store', () => {
  const job = (
    id: string,
    experiment: string,
    status: JobRecord['status'] = 'queued',
  ): JobRecord => ({
    id,
    idempotencyKey: `key:${id}`,
    modelId: 'hf-seedance-2.5-i2v',
    provider: 'higgsfield',
    status,
    input: {
      prompt: 'x',
      imageUrl: 'https://i',
      durationS: 4,
      resolution: '480p',
      withAudio: true,
    },
    units: 4,
    costUsd: 0.4708,
    costSource: 'provider_rate',
    submitAttempts: 1,
    outputs: [],
    experiment,
    createdAt: `2026-12-14T12:00:0${id.at(-1)}.000Z`,
    updatedAt: '2026-12-14T12:00:00.000Z',
  });

  it('keeps jobs between requests, by id, by key and by experiment', async () => {
    const store = new SqlJobStore(await sqliteDatabase(await appMigrations()));
    await store.put(job('j1', '0.7-a'));
    await store.put(job('j2', '0.7-a'));
    await store.put(job('j3', '0.7-b'));
    await store.put({
      ...job('j1', '0.7-a', 'completed'),
      outputs: [{ kind: 'video', url: 'https://v' }],
    });

    expect((await store.get('j1'))?.status).toBe('completed');
    expect((await store.getByIdempotencyKey('key:j2'))?.id).toBe('j2');
    expect(await store.get('nope')).toBeUndefined();
    expect((await store.byExperiment('0.7-a')).map((j) => [j.id, j.status])).toEqual([
      ['j1', 'completed'],
      ['j2', 'queued'],
    ]);
  });
});
