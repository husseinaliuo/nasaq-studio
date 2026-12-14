import type { SqlDatabase } from './budget';
import type { JobStore } from './store';
import type { JobRecord } from './types';

/**
 * Jobs in D1 (table gateway_jobs, migration 0002), so a test can be started in one request and
 * followed in later ones. Phase 1 moves to the jobs table of the data model, with the user.
 */
export class SqlJobStore implements JobStore {
  constructor(private readonly db: SqlDatabase) {}

  async get(id: string) {
    const row = await this.db
      .prepare('SELECT data FROM gateway_jobs WHERE id = ?1')
      .bind(id)
      .first<{ data: string }>();
    return row ? (JSON.parse(row.data) as JobRecord) : undefined;
  }

  async getByIdempotencyKey(key: string) {
    const row = await this.db
      .prepare('SELECT data FROM gateway_jobs WHERE idempotency_key = ?1')
      .bind(key)
      .first<{ data: string }>();
    return row ? (JSON.parse(row.data) as JobRecord) : undefined;
  }

  async put(job: JobRecord) {
    await this.db
      .prepare(
        `INSERT INTO gateway_jobs
           (id, idempotency_key, experiment, model_id, provider, status, data, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
         ON CONFLICT (id) DO UPDATE SET
           experiment = excluded.experiment, status = excluded.status,
           data = excluded.data, updated_at = excluded.updated_at`,
      )
      .bind(
        job.id,
        job.idempotencyKey,
        job.experiment ?? null,
        job.modelId,
        job.provider,
        job.status,
        JSON.stringify(job),
        job.createdAt,
        job.updatedAt,
      )
      .run();
  }

  /** Every job of an experiment, oldest first. */
  async byExperiment(experiment: string): Promise<JobRecord[]> {
    const rows = await this.db
      .prepare('SELECT data FROM gateway_jobs WHERE experiment = ?1 ORDER BY created_at, id')
      .bind(experiment)
      .all<{ data: string }>();
    return rows.results.map((row) => JSON.parse(row.data) as JobRecord);
  }
}
