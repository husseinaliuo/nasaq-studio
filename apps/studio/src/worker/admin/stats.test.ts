import type { SqlDatabase } from '@nasaq/gateway';
import { appMigrations, sqliteDatabase } from '@nasaq/gateway/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { StatsService, baghdadDay, periodDays } from './stats';

// The numbers tab, on rows written by hand: no route, no provider, no money spent.

const NOW = Date.parse('2026-12-16T09:00:00Z'); // noon in Baghdad
const USER = 'u1';

let db: SqlDatabase;

beforeEach(async () => {
  db = await sqliteDatabase(await appMigrations());
  // 01:00 on 10 December in Baghdad, the first day of the week shown.
  await insert('users', {
    id: USER,
    phone: '9647701234567',
    created_at: '2026-12-09T22:00:00.000Z',
    updated_at: '2026-12-09T22:00:00.000Z',
  });
});

async function insert(table: string, row: Record<string, unknown>) {
  const columns = Object.keys(row);
  await db
    .prepare(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map((_, i) => `?${i + 1}`).join(', ')})`,
    )
    .bind(...Object.values(row))
    .run();
}

async function project(id: string, templateId: string, createdAt: string, writerMs: number | null) {
  await insert('projects', {
    id,
    user_id: USER,
    idea: 'فكرة',
    template_id: templateId,
    dialect_id: 'ar-IQ-baghdad',
    status: 'writing',
    writer_ms: writerMs,
    created_at: createdAt,
    updated_at: createdAt,
  });
}

async function video(
  id: string,
  projectId: string,
  status: 'done' | 'failed' | 'video',
  createdAt: string,
  extra: Record<string, unknown> = {},
) {
  await insert('generations', {
    id,
    project_id: projectId,
    user_id: USER,
    tier: 'fast',
    status,
    credits: 10,
    image_model: 'hf-soul-2',
    video_model: 'hf-video',
    resolution: '720p',
    seconds: 15,
    image_prompt: 'a',
    video_prompt: 'b',
    created_at: createdAt,
    updated_at: createdAt,
    ...(status === 'done' ? { video_key: `videos/${id}.mp4` } : {}),
    ...(status === 'failed' ? { failure: 'timed_out' } : {}),
    ...extra,
  });
}

async function spend(
  id: string,
  experiment: string,
  usd: number,
  status: 'reserved' | 'spent' | 'released',
  createdAt: string,
  provider = 'higgsfield',
) {
  await insert('provider_spend', {
    id,
    provider,
    model_id: 'm',
    experiment,
    usd_micros: Math.round(usd * 1e6),
    cost_source: 'registry',
    capped: provider === 'higgsfield' ? 1 : 0,
    status,
    created_at: createdAt,
    updated_at: createdAt,
  });
}

let balance = 0;
async function ledger(reason: string, delta: number, refId: string | null, createdAt: string) {
  balance += delta;
  await insert('credit_ledger', {
    id: crypto.randomUUID(),
    user_id: USER,
    delta,
    reason,
    ref_type: refId ? 'hold' : null,
    ref_id: refId,
    balance_after: balance,
    created_at: createdAt,
  });
}

/** A week of the staging kind: a video made after midnight in Baghdad, a team test, and more. */
async function week() {
  balance = 0;
  await ledger('trial', 16, null, '2026-12-09T22:00:00.000Z');
  // 9 December in Baghdad (23:59:59): before the week, but still in the all-time numbers.
  await project('p0', 'tahshish', '2026-12-09T20:00:00.000Z', 20_000);
  await video('g0', 'p0', 'done', '2026-12-09T20:59:59.000Z', {
    finished_at: '2026-12-09T21:03:00.000Z',
    seconds: 20,
    cost_usd: 1,
  });
  // 23:00 on the 15th in Baghdad: failed, and its credits all given back.
  await project('p2', 'tahshish', '2026-12-15T19:00:00.000Z', 29_000);
  await video('g2', 'p2', 'failed', '2026-12-15T20:00:00.000Z');
  await ledger('hold', -5, 'g2', '2026-12-15T20:00:00.000Z');
  await ledger('release', 5, 'g2', '2026-12-15T20:10:00.000Z');
  // 02:30 on the 16th in Baghdad, though it is still the 15th in UTC.
  await project('p1', 'free', '2026-12-15T23:00:00.000Z', 6_000);
  await spend('s1', 'scenario', 0.01, 'spent', '2026-12-15T23:00:30.000Z', 'anthropic');
  await video('g1', 'p1', 'done', '2026-12-15T23:30:00.000Z', {
    finished_at: '2026-12-15T23:33:00.000Z',
    cost_usd: 0.75,
  });
  await spend('s2', 'gen:g1', 0.75, 'spent', '2026-12-15T23:31:00.000Z');
  await ledger('hold', -10, 'g1', '2026-12-15T23:30:00.000Z');
  await ledger('settle', 2, 'g1', '2026-12-15T23:33:00.000Z');
  // A team test on the 14th, and one the provider never charged.
  await spend('s3', 'dialect-test', 2, 'spent', '2026-12-14T10:00:00.000Z');
  await spend('s4', 'dialect-test', 3, 'released', '2026-12-14T11:00:00.000Z');
  // Being made right now, and one that should have finished long ago.
  await project('p4', 'tahshish', '2026-12-16T08:00:00.000Z', null);
  await video('g4', 'p4', 'video', '2026-12-16T08:55:00.000Z');
  await spend('s5', 'gen:g4', 0.5, 'reserved', '2026-12-16T08:55:00.000Z');
  await ledger('hold', -7, 'g4', '2026-12-16T08:55:00.000Z');
  await project('p5', 'talking', '2026-12-16T06:00:00.000Z', 10_000);
  await video('g5', 'p5', 'video', '2026-12-16T07:00:00.000Z');
}

describe('the days', () => {
  it('turns over at midnight in Baghdad, not in UTC', () => {
    expect(baghdadDay(Date.parse('2026-12-15T20:59:59.999Z'))).toBe('2026-12-15');
    expect(baghdadDay(Date.parse('2026-12-15T21:00:00.000Z'))).toBe('2026-12-16');
    expect(periodDays(7, NOW)).toEqual([
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
    ]);
    expect(periodDays(30, NOW)[0]).toBe('2026-11-17');
    expect(periodDays(90, NOW)).toHaveLength(90);
  });
});

describe('the numbers tab', () => {
  it('counts each thing on its Baghdad day', async () => {
    await week();
    const stats = await new StatsService({ db, now: () => NOW }).stats(7, true);
    const day = (d: string) => stats.days.find((x) => x.day === d)!;

    expect(stats.today).toBe('2026-12-16');
    expect(stats.days.map((d) => d.day)).toEqual(periodDays(7, NOW));
    expect(day('2026-12-16')).toEqual({
      day: '2026-12-16',
      videosDone: 1,
      videosFailed: 0,
      scenarios: 3,
      newAccounts: 0,
      creditsSpent: 8,
      costUsd: { userVideos: 0.75, scenarios: 0.01, tests: 0 },
    });
    expect(day('2026-12-15')).toMatchObject({
      videosDone: 0,
      videosFailed: 1,
      scenarios: 1,
      creditsSpent: 0,
    });
    expect(day('2026-12-14').costUsd).toEqual({ userVideos: 0, scenarios: 0, tests: 2 });
    expect(day('2026-12-10').newAccounts).toBe(1);

    expect(stats.now).toEqual({ running: 1, stuck: 1, openReports: 0, accounts: 1 });
    expect(stats.videos).toEqual({
      total: 4,
      done: 1,
      failed: 1,
      avgMinutes: 3,
      avgSeconds: 15,
      byTemplate: [
        { templateId: 'tahshish', count: 2 },
        { templateId: 'free', count: 1 },
        { templateId: 'talking', count: 1 },
      ],
      failures: [{ reason: 'timed_out', count: 1 }],
    });
    expect(stats.scenarios).toEqual({
      total: 4,
      avgWriteSeconds: 15,
      byTemplate: [
        { templateId: 'tahshish', count: 2, avgWriteSeconds: 29 },
        { templateId: 'free', count: 1, avgWriteSeconds: 6 },
        { templateId: 'talking', count: 1, avgWriteSeconds: 10 },
      ],
    });
    expect(stats.money).toEqual({
      // Reserved counts against the cap too; what was released does not.
      budget: {
        totalUsd: 15,
        usedUsd: 3.25,
        leftUsd: 11.75,
        userVideosUsd: 1.25,
        testsUsd: 2,
        // 1.75 USD for 35 seconds of finished video: 0.05 a second.
        secondsLeft: 235,
      },
      videoCostUsd: { average: 0.75, perSecond: 0.05 },
      credits: { trial: 16, granted: 0, spent: 8, held: 7, inAccounts: 1 },
    });
  });

  it('leaves the money out for the rest of the team', async () => {
    await week();
    const stats = await new StatsService({ db, now: () => NOW }).stats(30, false);
    expect(stats.days).toHaveLength(30);
    expect(stats.money).toBeUndefined();
    for (const d of stats.days) {
      expect(d).not.toHaveProperty('costUsd');
      expect(d).not.toHaveProperty('creditsSpent');
    }
    // The video made before the week is in the month.
    expect(stats.videos.total).toBe(5);
  });

  it('shows an empty week as zeros, not gaps', async () => {
    const stats = await new StatsService({ db, now: () => NOW }).stats(7, true);
    expect(stats.days).toHaveLength(7);
    expect(stats.days.every((d) => d.videosDone === 0 && d.costUsd?.tests === 0)).toBe(true);
    expect(stats.videos).toMatchObject({ total: 0, avgMinutes: null, avgSeconds: null });
    expect(stats.scenarios.avgWriteSeconds).toBeNull();
    expect(stats.money?.budget).toMatchObject({ usedUsd: 0, leftUsd: 15, secondsLeft: null });
    expect(stats.money?.videoCostUsd).toEqual({ average: null, perSecond: null });
  });
});
