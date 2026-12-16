import {
  STUCK_AFTER_MINUTES,
  type AdminStats,
  type AdminStatsDay,
  type GenerationFailure,
  type StatsPeriod,
} from '@nasaq/api';
import type { SqlDatabase } from '@nasaq/gateway';
import { BUDGET } from '../budget';
import { VIDEO_EXPERIMENT_PREFIX } from '../generations/service';
import { FREE_EXPERIMENT, OWN_EXPERIMENT, SCENARIO_EXPERIMENT } from '../routes/projects';

/*
 * The numbers tab of the panel (owner, 16 Dec 2026). A day is a day in Baghdad: a video made at
 * 1 AM in Baghdad counts on that day, not on the UTC day before it. Money (what the providers
 * charged, the Higgsfield budget and the credits) is read only when an admin asks.
 */

/** Iraq keeps UTC+3 all year: it has had no summer time since 2008. */
export const BAGHDAD_OFFSET_HOURS = 3;
const OFFSET_MS = BAGHDAD_OFFSET_HOURS * 3_600_000;
const DAY_MS = 86_400_000;
/** The Baghdad day of a stored UTC time, in SQL. */
const dayOf = (column: string) => `date(${column}, '+${BAGHDAD_OFFSET_HOURS} hours')`;

/** The Baghdad day (YYYY-MM-DD) of a moment. */
export const baghdadDay = (ms: number) => new Date(ms + OFFSET_MS).toISOString().slice(0, 10);

/** The first moment of a Baghdad day, as the UTC text every table keeps. */
const startOf = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - OFFSET_MS).toISOString();

/** The `period` days ending today, oldest first. */
export function periodDays(period: StatsPeriod, now: number): string[] {
  const today = Date.parse(`${baghdadDay(now)}T00:00:00Z`);
  return Array.from({ length: period }, (_, i) =>
    new Date(today - (period - 1 - i) * DAY_MS).toISOString().slice(0, 10),
  );
}

const USER_VIDEO = `substr(experiment, 1, ${VIDEO_EXPERIMENT_PREFIX.length}) = '${VIDEO_EXPERIMENT_PREFIX}'`;
const SCENARIO = `experiment IN ('${SCENARIO_EXPERIMENT}', '${OWN_EXPERIMENT}', '${FREE_EXPERIMENT}')`;
/** A video credit hold, and the line that closed it (the charge kept, or all of it given back). */
const CLOSED_HOLD = `credit_ledger h JOIN credit_ledger c
  ON c.ref_id = h.ref_id AND c.reason IN ('settle', 'release')`;

const usd = (micros: number | null | undefined) => Math.round((micros ?? 0) / 100) / 1e4;
const round = (value: number | null | undefined, places: number) =>
  value === null || value === undefined ? null : Math.round(value * 10 ** places) / 10 ** places;
const byDay = <T extends { day: string }>(rows: T[]) => new Map(rows.map((r) => [r.day, r]));

export class StatsService {
  private readonly now: () => number;

  constructor(private readonly d: { db: SqlDatabase; now?: () => number }) {
    this.now = d.now ?? Date.now;
  }

  private all<T>(query: string, ...values: unknown[]) {
    return this.d.db
      .prepare(query)
      .bind(...values)
      .all<T>()
      .then((r) => r.results);
  }

  private first<T>(query: string, ...values: unknown[]) {
    return this.d.db
      .prepare(query)
      .bind(...values)
      .first<T>();
  }

  async stats(period: StatsPeriod, withMoney: boolean): Promise<AdminStats> {
    const now = this.now();
    const days = periodDays(period, now);
    const from = startOf(days[0]!);
    const stuckBefore = new Date(now - STUCK_AFTER_MINUTES * 60_000).toISOString();

    const [videoDays, scenarioDays, accountDays, videos, templates, failures, scenarios, live] =
      await Promise.all([
        this.all<{ day: string; done: number; failed: number }>(
          `SELECT ${dayOf('created_at')} AS day,
             SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS done,
             SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed
           FROM generations WHERE created_at >= ?1 GROUP BY day`,
          from,
        ),
        this.all<{ day: string; n: number }>(
          `SELECT ${dayOf('created_at')} AS day, COUNT(*) AS n FROM projects
           WHERE created_at >= ?1 GROUP BY day`,
          from,
        ),
        this.all<{ day: string; n: number }>(
          `SELECT ${dayOf('created_at')} AS day, COUNT(*) AS n FROM users
           WHERE created_at >= ?1 GROUP BY day`,
          from,
        ),
        this.first<{
          total: number;
          done: number | null;
          failed: number | null;
          minutes: number | null;
          seconds: number | null;
        }>(
          `SELECT COUNT(*) AS total,
             SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS done,
             SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
             AVG(CASE WHEN status = 'done' AND finished_at IS NOT NULL
               THEN (julianday(finished_at) - julianday(created_at)) * 1440 END) AS minutes,
             AVG(CASE WHEN status = 'done' THEN seconds END) AS seconds
           FROM generations WHERE created_at >= ?1`,
          from,
        ),
        this.all<{ template_id: string; n: number }>(
          `SELECT p.template_id, COUNT(*) AS n FROM generations g JOIN projects p ON p.id = g.project_id
           WHERE g.created_at >= ?1 GROUP BY p.template_id ORDER BY n DESC, p.template_id`,
          from,
        ),
        this.all<{ failure: GenerationFailure; n: number }>(
          `SELECT failure, COUNT(*) AS n FROM generations
           WHERE status = 'failed' AND created_at >= ?1 GROUP BY failure ORDER BY n DESC, failure`,
          from,
        ),
        // writer_ms is empty while a scenario is written: those are counted, not timed.
        this.all<{ template_id: string; n: number; ms: number | null; timed: number }>(
          `SELECT template_id, COUNT(*) AS n, SUM(writer_ms) AS ms, COUNT(writer_ms) AS timed
           FROM projects WHERE created_at >= ?1 GROUP BY template_id ORDER BY n DESC, template_id`,
          from,
        ),
        this.first<{
          running: number | null;
          stuck: number | null;
          reports: number;
          accounts: number;
        }>(
          `SELECT
             (SELECT SUM(CASE WHEN created_at >= ?1 THEN 1 ELSE 0 END) FROM generations
               WHERE status NOT IN ('done', 'failed')) AS running,
             (SELECT SUM(CASE WHEN created_at < ?1 THEN 1 ELSE 0 END) FROM generations
               WHERE status NOT IN ('done', 'failed')) AS stuck,
             (SELECT COUNT(*) FROM reports WHERE status = 'open') AS reports,
             (SELECT COUNT(*) FROM users) AS accounts`,
          stuckBefore,
        ),
      ]);

    const money = withMoney ? await this.money(from) : null;
    const v = byDay(videoDays);
    const sc = byDay(scenarioDays);
    const ac = byDay(accountDays);
    const daysOut: AdminStatsDay[] = days.map((day) => ({
      day,
      videosDone: v.get(day)?.done ?? 0,
      videosFailed: v.get(day)?.failed ?? 0,
      scenarios: sc.get(day)?.n ?? 0,
      newAccounts: ac.get(day)?.n ?? 0,
      ...(money
        ? {
            creditsSpent: money.creditDays.get(day)?.spent ?? 0,
            costUsd: (() => {
              const c = money.costDays.get(day);
              return {
                userVideos: usd(c?.user_videos),
                scenarios: usd(c?.scenarios),
                tests: usd((c?.total ?? 0) - (c?.user_videos ?? 0) - (c?.scenarios ?? 0)),
              };
            })(),
          }
        : {}),
    }));

    const written = scenarios.reduce((sum, r) => sum + r.n, 0);
    const writeMs = scenarios.reduce((sum, r) => sum + (r.ms ?? 0), 0);
    const timed = scenarios.reduce((sum, r) => sum + r.timed, 0);
    const seconds = (ms: number, n: number) => (n ? round(ms / n / 1000, 1) : null);

    return {
      period,
      today: days.at(-1)!,
      days: daysOut,
      now: {
        running: live?.running ?? 0,
        stuck: live?.stuck ?? 0,
        openReports: live?.reports ?? 0,
        accounts: live?.accounts ?? 0,
      },
      videos: {
        total: videos?.total ?? 0,
        done: videos?.done ?? 0,
        failed: videos?.failed ?? 0,
        avgMinutes: round(videos?.minutes, 2),
        avgSeconds: round(videos?.seconds, 1),
        byTemplate: templates.map((r) => ({ templateId: r.template_id, count: r.n })),
        failures: failures.map((r) => ({ reason: r.failure, count: r.n })),
      },
      scenarios: {
        total: written,
        avgWriteSeconds: seconds(writeMs, timed),
        byTemplate: scenarios.map((r) => ({
          templateId: r.template_id,
          count: r.n,
          avgWriteSeconds: seconds(r.ms ?? 0, r.timed),
        })),
      },
      ...(money ? { money: money.view } : {}),
    };
  }

  /** What things cost and where the credits went: admins only. */
  private async money(from: string) {
    const [costDays, creditDays, budget, cost, allTime, given, held, left] = await Promise.all([
      this.all<{ day: string; user_videos: number; scenarios: number; total: number }>(
        `SELECT ${dayOf('created_at')} AS day,
           SUM(CASE WHEN ${USER_VIDEO} THEN usd_micros ELSE 0 END) AS user_videos,
           SUM(CASE WHEN ${SCENARIO} THEN usd_micros ELSE 0 END) AS scenarios,
           SUM(usd_micros) AS total
         FROM provider_spend WHERE status = 'spent' AND created_at >= ?1 GROUP BY day`,
        from,
      ),
      this.all<{ day: string; spent: number }>(
        `SELECT ${dayOf('h.created_at')} AS day, SUM(-h.delta - c.delta) AS spent
         FROM ${CLOSED_HOLD} WHERE h.reason = 'hold' AND h.created_at >= ?1 GROUP BY day`,
        from,
      ),
      // What the gateway counts against the cap: reserved and spent, as spendView does.
      this.first<{ used: number | null; user_videos: number | null }>(
        `SELECT SUM(usd_micros) AS used,
           SUM(CASE WHEN ${USER_VIDEO} THEN usd_micros ELSE 0 END) AS user_videos
         FROM provider_spend WHERE provider = 'higgsfield' AND capped = 1 AND status <> 'released'`,
      ),
      this.first<{ average: number | null; usd: number | null; seconds: number | null }>(
        `SELECT AVG(cost_usd) AS average, SUM(cost_usd) AS usd, SUM(seconds) AS seconds
         FROM generations WHERE status = 'done' AND created_at >= ?1`,
        from,
      ),
      this.first<{ usd: number | null; seconds: number | null }>(
        "SELECT SUM(cost_usd) AS usd, SUM(seconds) AS seconds FROM generations WHERE status = 'done'",
      ),
      this.first<{ trial: number | null; granted: number | null }>(
        `SELECT SUM(CASE WHEN reason = 'trial' THEN delta ELSE 0 END) AS trial,
           SUM(CASE WHEN reason = 'grant' THEN delta ELSE 0 END) AS granted
         FROM credit_ledger WHERE created_at >= ?1`,
        from,
      ),
      this.first<{ n: number | null }>(
        `SELECT SUM(-h.delta) AS n FROM credit_ledger h WHERE h.reason = 'hold' AND NOT EXISTS (
           SELECT 1 FROM credit_ledger c WHERE c.ref_id = h.ref_id AND c.reason IN ('settle', 'release'))`,
      ),
      this.first<{ n: number | null }>(
        `SELECT SUM((SELECT balance_after FROM credit_ledger l WHERE l.user_id = u.id
           ORDER BY seq DESC LIMIT 1)) AS n FROM users u`,
      ),
    ]);

    const totalUsd = BUDGET.totalUsd.higgsfield ?? 0;
    const usedUsd = usd(budget?.used);
    const leftUsd = Math.max(0, Math.round((totalUsd - usedUsd) * 1e4) / 1e4);
    const userVideosUsd = usd(budget?.user_videos);
    const perSecondAllTime = allTime?.usd && allTime.seconds ? allTime.usd / allTime.seconds : null;
    return {
      costDays: byDay(costDays),
      creditDays: byDay(creditDays),
      view: {
        budget: {
          totalUsd,
          usedUsd,
          leftUsd,
          userVideosUsd,
          testsUsd: Math.round((usedUsd - userVideosUsd) * 1e4) / 1e4,
          secondsLeft: perSecondAllTime ? Math.floor(leftUsd / perSecondAllTime) : null,
        },
        videoCostUsd: {
          average: round(cost?.average, 4),
          perSecond: cost?.usd && cost.seconds ? round(cost.usd / cost.seconds, 4) : null,
        },
        credits: {
          trial: given?.trial ?? 0,
          granted: given?.granted ?? 0,
          spent: creditDays.reduce((sum, r) => sum + r.spent, 0),
          held: held?.n ?? 0,
          inAccounts: left?.n ?? 0,
        },
      },
    };
  }
}
