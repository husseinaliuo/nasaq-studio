import type { ReportReason } from '@nasaq/api';
import type { SqlDatabase } from '@nasaq/gateway';

/*
 * Reports (task 1.5): the "report" button on every video. A report waits for the admin queue
 * (task 1.8); a person sending the same report twice keeps the one that is open.
 */

export interface Report {
  id: string;
  status: 'open' | 'reviewed';
}

export class ReportService {
  private readonly now: () => number;

  constructor(private readonly d: { db: SqlDatabase; now?: () => number }) {
    this.now = d.now ?? Date.now;
  }

  async report(p: {
    reporterId: string;
    generationId: string;
    reason: ReportReason;
    note?: string;
  }): Promise<Report> {
    const open = await this.openFor(p.reporterId, p.generationId);
    if (open) return open;
    const id = crypto.randomUUID();
    const at = new Date(this.now()).toISOString();
    try {
      await this.d.db
        .prepare(
          `INSERT INTO reports (id, reporter_id, target_type, target_id, reason, note, status, created_at, updated_at)
           VALUES (?1, ?2, 'generation', ?3, ?4, ?5, 'open', ?6, ?6)`,
        )
        .bind(id, p.reporterId, p.generationId, p.reason, p.note ?? null, at)
        .run();
    } catch (err) {
      // The same report sent twice at once: the other one was written first.
      const raced = await this.openFor(p.reporterId, p.generationId);
      if (raced) return raced;
      throw err;
    }
    return { id, status: 'open' };
  }

  private async openFor(reporterId: string, generationId: string): Promise<Report | null> {
    const row = await this.d.db
      .prepare(
        `SELECT id, status FROM reports
         WHERE reporter_id = ?1 AND target_type = 'generation' AND target_id = ?2 AND status = 'open'`,
      )
      .bind(reporterId, generationId)
      .first<Report>();
    return row ?? null;
  }
}
