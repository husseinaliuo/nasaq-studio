import {
  STUCK_AFTER_MINUTES,
  type AccountStatus,
  type AdminAuditEntry,
  type AdminJob,
  type AdminOverview,
  type AdminReport,
  type AdminUserDetail,
  type AdminUserRow,
  type ReportDecision,
  type ReportReason,
} from '@nasaq/api';
import type { SqlDatabase } from '@nasaq/gateway';
import { displayPhone as formatPhone } from '../auth/phone';
import { CreditService } from '../credits/service';
import { fromRow, type Generation, type Row } from '../generations/service';

/*
 * What the admin panel reads and does (task 1.8). Every change is written to audit_log in the
 * same batch as the change itself.
 */

const USER_PAGE = 50;
const REPORT_PAGE = 50;
const AUDIT_PAGE = 100;

const round = (usd: number) => Math.round(usd * 1e4) / 1e4;

export class AdminError extends Error {
  constructor(readonly code: 'REPORT_NOT_FOUND' | 'USER_NOT_FOUND' | 'CANNOT_SUSPEND_STAFF') {
    super(code);
  }
}

export class AdminService {
  private readonly now: () => number;

  constructor(private readonly d: { db: SqlDatabase; now?: () => number }) {
    this.now = d.now ?? Date.now;
  }

  private iso() {
    return new Date(this.now()).toISOString();
  }

  private today() {
    return this.iso().slice(0, 10);
  }

  async overview(): Promise<AdminOverview> {
    const db = this.d.db;
    const today = this.today();
    const [users, videos, reports, scenarios, credits] = await Promise.all([
      db
        .prepare(
          'SELECT COUNT(*) AS total, SUM(CASE WHEN substr(created_at, 1, 10) = ?1 THEN 1 ELSE 0 END) AS today FROM users',
        )
        .bind(today)
        .first<{ total: number; today: number | null }>(),
      db
        .prepare(
          `SELECT
             SUM(CASE WHEN substr(created_at, 1, 10) = ?1 THEN 1 ELSE 0 END) AS today,
             SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS done,
             SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
             SUM(CASE WHEN status NOT IN ('done', 'failed') THEN 1 ELSE 0 END) AS running,
             SUM(cost_usd) AS cost,
             SUM(CASE WHEN substr(created_at, 1, 10) = ?1 THEN cost_usd ELSE 0 END) AS cost_today
           FROM generations`,
        )
        .bind(today)
        .first<{
          today: number | null;
          done: number | null;
          failed: number | null;
          running: number | null;
          cost: number | null;
          cost_today: number | null;
        }>(),
      db.prepare("SELECT COUNT(*) AS n FROM reports WHERE status = 'open'").first<{ n: number }>(),
      db
        .prepare(
          'SELECT SUM(writer_cost_usd) AS cost, SUM(CASE WHEN substr(created_at, 1, 10) = ?1 THEN writer_cost_usd ELSE 0 END) AS cost_today FROM projects',
        )
        .bind(today)
        .first<{ cost: number | null; cost_today: number | null }>(),
      db
        .prepare(
          `SELECT
             SUM(CASE WHEN status = 'done' THEN credits ELSE 0 END) AS charged,
             SUM(CASE WHEN status NOT IN ('done', 'failed') THEN credits ELSE 0 END) AS held
           FROM generations`,
        )
        .first<{ charged: number | null; held: number | null }>(),
    ]);
    return {
      users: { total: users?.total ?? 0, newToday: users?.today ?? 0 },
      videos: {
        today: videos?.today ?? 0,
        done: videos?.done ?? 0,
        failed: videos?.failed ?? 0,
        running: videos?.running ?? 0,
      },
      openReports: reports?.n ?? 0,
      costUsd: {
        scenarios: round(scenarios?.cost ?? 0),
        videos: round(videos?.cost ?? 0),
        today: round((scenarios?.cost_today ?? 0) + (videos?.cost_today ?? 0)),
      },
      credits: { charged: credits?.charged ?? 0, held: credits?.held ?? 0 },
    };
  }

  /** The newest accounts, or those whose number ends with the digits searched for. */
  async users(search?: string): Promise<AdminUserRow[]> {
    const digits = (search ?? '').replace(/\D/gu, '');
    const rows = await this.d.db
      .prepare(
        `SELECT u.id, u.phone, u.role, u.status, u.created_at,
           COALESCE((SELECT balance_after FROM credit_ledger l WHERE l.user_id = u.id ORDER BY seq DESC LIMIT 1), 0) AS balance
         FROM users u
         WHERE ?1 = '' OR u.phone LIKE '%' || ?1
         ORDER BY u.created_at DESC LIMIT ?2`,
      )
      .bind(digits, USER_PAGE)
      .all<{
        id: string;
        phone: string;
        role: string;
        status: string;
        created_at: string;
        balance: number;
      }>();
    return rows.results.map((r) => ({
      id: r.id,
      phone: formatPhone(r.phone),
      role: r.role,
      status: r.status,
      balance: r.balance,
      createdAt: r.created_at,
    }));
  }

  async user(id: string): Promise<AdminUserDetail | null> {
    const db = this.d.db;
    const row = await this.userRow(id);
    if (!row) return null;
    const [history, projects, generations] = await Promise.all([
      db
        .prepare(
          'SELECT delta, reason, balance_after, created_at FROM credit_ledger WHERE user_id = ?1 ORDER BY seq DESC LIMIT 50',
        )
        .bind(id)
        .all<{ delta: number; reason: string; balance_after: number; created_at: string }>(),
      db
        .prepare('SELECT COUNT(*) AS n FROM projects WHERE user_id = ?1')
        .bind(id)
        .first<{ n: number }>(),
      db
        .prepare(
          'SELECT id, status, credits, cost_usd, created_at FROM generations WHERE user_id = ?1 ORDER BY created_at DESC LIMIT 20',
        )
        .bind(id)
        .all<{
          id: string;
          status: AdminUserDetail['generations'][number]['status'];
          credits: number;
          cost_usd: number;
          created_at: string;
        }>(),
    ]);
    return {
      ...row,
      history: history.results.map((h) => ({
        delta: h.delta,
        reason: h.reason,
        balanceAfter: h.balance_after,
        createdAt: h.created_at,
      })),
      projects: projects?.n ?? 0,
      generations: generations.results.map((g) => ({
        id: g.id,
        status: g.status,
        credits: g.credits,
        costUsd: round(g.cost_usd),
        createdAt: g.created_at,
      })),
    };
  }

  private async userRow(id: string): Promise<AdminUserRow | null> {
    const r = await this.d.db
      .prepare(
        `SELECT u.id, u.phone, u.role, u.status, u.created_at,
           COALESCE((SELECT balance_after FROM credit_ledger l WHERE l.user_id = u.id ORDER BY seq DESC LIMIT 1), 0) AS balance
         FROM users u WHERE u.id = ?1`,
      )
      .bind(id)
      .first<{
        id: string;
        phone: string;
        role: string;
        status: string;
        created_at: string;
        balance: number;
      }>();
    return r
      ? {
          id: r.id,
          phone: formatPhone(r.phone),
          role: r.role,
          status: r.status,
          balance: r.balance,
          createdAt: r.created_at,
        }
      : null;
  }

  /**
   * Reports waiting for a decision (oldest first), or the newest decided ones. The video link
   * is made by the caller, which knows the server's address and key.
   */
  async reports(status: 'open' | 'reviewed'): Promise<
    {
      report: Omit<AdminReport, 'generation'>;
      generation: Generation | null;
      ownerPhone: string | null;
      ownerStatus: AccountStatus;
    }[]
  > {
    const rows = await this.d.db
      .prepare(
        `SELECT r.id AS report_id, r.reason, r.note, r.status AS report_status,
           r.created_at AS report_created_at, r.target_id,
           reporter.phone AS reporter_phone, owner.phone AS owner_phone, owner.status AS owner_status, g.*
         FROM reports r
         JOIN users reporter ON reporter.id = r.reporter_id
         LEFT JOIN generations g ON g.id = r.target_id AND r.target_type = 'generation'
         LEFT JOIN users owner ON owner.id = g.user_id
         WHERE r.status = ?1
         ORDER BY r.created_at ${status === 'open' ? 'ASC' : 'DESC'}, r.id LIMIT ?2`,
      )
      .bind(status, REPORT_PAGE)
      .all<
        Row & {
          report_id: string;
          reason: ReportReason;
          note: string | null;
          report_status: 'open' | 'reviewed';
          report_created_at: string;
          target_id: string;
          reporter_phone: string;
          owner_phone: string | null;
          owner_status: AccountStatus | null;
        }
      >();
    return rows.results.map((r) => ({
      report: {
        id: r.report_id,
        reason: r.reason,
        ...(r.note ? { note: r.note } : {}),
        status: r.report_status,
        createdAt: r.report_created_at,
        reporterPhone: formatPhone(r.reporter_phone),
      },
      // A video deleted with its owner's account leaves the report without it.
      generation: r.project_id ? fromRow(r) : null,
      ownerPhone: r.owner_phone ? formatPhone(r.owner_phone) : null,
      ownerStatus: r.owner_status ?? 'active',
    }));
  }

  /** Closes a report; "hide" also hides the video from its owner. Both are audited. */
  async decide(actorId: string, reportId: string, decision: ReportDecision): Promise<void> {
    const db = this.d.db;
    const report = await db
      .prepare('SELECT id, target_type, target_id, status FROM reports WHERE id = ?1')
      .bind(reportId)
      .first<{ id: string; target_type: string; target_id: string; status: string }>();
    if (!report) throw new AdminError('REPORT_NOT_FOUND');
    const at = this.iso();
    const audit = (
      action: string,
      targetType: string,
      targetId: string,
      before: unknown,
      after: unknown,
    ) =>
      db
        .prepare(
          'INSERT INTO audit_log (id, actor_id, action, target_type, target_id, before, after, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)',
        )
        .bind(
          crypto.randomUUID(),
          actorId,
          action,
          targetType,
          targetId,
          JSON.stringify(before),
          JSON.stringify(after),
          at,
        );
    // The video is hidden before the report is closed: if a step fails, the report stays open
    // and deciding again finishes it (hiding twice changes nothing).
    if (decision === 'hide' && report.target_type === 'generation') {
      await db
        .prepare(
          'UPDATE generations SET hidden_at = COALESCE(hidden_at, ?2), updated_at = ?2 WHERE id = ?1',
        )
        .bind(report.target_id, at)
        .run();
      await audit(
        'generation.hide',
        'generation',
        report.target_id,
        { hidden: false },
        { hidden: true },
      ).run();
      // Every other open report on the same video is answered by this one.
      await db
        .prepare(
          "UPDATE reports SET status = 'reviewed', updated_at = ?2 WHERE target_type = 'generation' AND target_id = ?1 AND status = 'open'",
        )
        .bind(report.target_id, at)
        .run();
    }
    await db
      .prepare("UPDATE reports SET status = 'reviewed', updated_at = ?2 WHERE id = ?1")
      .bind(reportId, at)
      .run();
    await audit(
      `report.${decision}`,
      'report',
      reportId,
      { status: report.status },
      { status: 'reviewed' },
    ).run();
  }

  private auditStep(
    actorId: string,
    action: string,
    target: { type: string; id: string },
    before: unknown,
    after: unknown,
  ) {
    return this.d.db
      .prepare(
        'INSERT INTO audit_log (id, actor_id, action, target_type, target_id, before, after, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)',
      )
      .bind(
        crypto.randomUUID(),
        actorId,
        action,
        target.type,
        target.id,
        JSON.stringify(before),
        JSON.stringify(after),
        this.iso(),
      )
      .run();
  }

  /**
   * Stops an account or lets it back in. A stopped account is signed out at once (sessions are
   * only honoured for active accounts) and can't sign in again. Team accounts are changed by
   * hand in the database, never from the panel.
   */
  async setStatus(actorId: string, userId: string, status: AccountStatus, reason: string) {
    const user = await this.d.db
      .prepare('SELECT id, role, status FROM users WHERE id = ?1')
      .bind(userId)
      .first<{ id: string; role: string; status: AccountStatus }>();
    if (!user) throw new AdminError('USER_NOT_FOUND');
    if (user.role !== 'user') throw new AdminError('CANNOT_SUSPEND_STAFF');
    if (user.status === status) return;
    await this.d.db
      .prepare('UPDATE users SET status = ?2 WHERE id = ?1')
      .bind(userId, status)
      .run();
    if (status === 'suspended') {
      await this.d.db
        .prepare('UPDATE sessions SET revoked_at = ?2 WHERE user_id = ?1 AND revoked_at IS NULL')
        .bind(userId, this.iso())
        .run();
    }
    await this.auditStep(
      actorId,
      status === 'suspended' ? 'user.suspend' : 'user.reinstate',
      { type: 'user', id: userId },
      { status: user.status },
      { status, reason },
    );
  }

  /**
   * Adds credits to an account by hand (owner, 16 Dec 2026). The ledger line and the audit line
   * share the grant id, so the log shows who added what and why. Returns the new balance.
   */
  async grantCredits(actorId: string, userId: string, amount: number, reason: string) {
    const user = await this.d.db
      .prepare('SELECT id FROM users WHERE id = ?1')
      .bind(userId)
      .first<{ id: string }>();
    if (!user) throw new AdminError('USER_NOT_FOUND');
    const credits = new CreditService({ db: this.d.db, secret: '', now: this.now });
    const before = await credits.balance(userId);
    const grantId = crypto.randomUUID();
    const balance = await credits.grant(userId, amount, grantId);
    await this.auditStep(
      actorId,
      'credits.grant',
      { type: 'user', id: userId },
      { balance: before },
      { balance, amount, reason, grantId },
    );
    return balance;
  }

  /** Failed videos and those running longer than they should, newest first. */
  async jobs(): Promise<AdminJob[]> {
    const stuckBefore = new Date(this.now() - STUCK_AFTER_MINUTES * 60_000).toISOString();
    const rows = await this.d.db
      .prepare(
        `SELECT g.*, u.phone AS owner_phone FROM generations g JOIN users u ON u.id = g.user_id
         WHERE g.status = 'failed' OR (g.status NOT IN ('done', 'failed') AND g.created_at < ?1)
         ORDER BY g.created_at DESC LIMIT ?2`,
      )
      .bind(stuckBefore, REPORT_PAGE)
      .all<Row & { owner_phone: string }>();
    return rows.results.map((r) => {
      const g = fromRow(r);
      return {
        id: g.id,
        ownerPhone: formatPhone(r.owner_phone),
        status: g.status,
        stuck: g.status !== 'failed',
        ...(g.failure ? { failure: g.failure } : {}),
        videoModel: g.videoModel,
        credits: g.credits,
        costUsd: round(g.costUsd),
        createdAt: g.createdAt,
        ...(g.finishedAt ? { finishedAt: g.finishedAt } : {}),
      };
    });
  }

  async audit(): Promise<AdminAuditEntry[]> {
    const rows = await this.d.db
      .prepare(
        `SELECT a.id, a.action, a.target_type, a.target_id, a.created_at, u.phone
         FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
         ORDER BY a.created_at DESC LIMIT ?1`,
      )
      .bind(AUDIT_PAGE)
      .all<{
        id: string;
        action: string;
        target_type: string;
        target_id: string;
        created_at: string;
        phone: string | null;
      }>();
    return rows.results.map((r) => ({
      id: r.id,
      actorPhone: r.phone ? formatPhone(r.phone) : '',
      action: r.action,
      targetType: r.target_type,
      targetId: r.target_id,
      createdAt: r.created_at,
    }));
  }
}
