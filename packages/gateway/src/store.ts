import type { JobRecord } from './types';

/**
 * Where jobs live. Phase 0 uses memory (one script run). Phase 1 stores them in the D1
 * `jobs` table with the user who asked, and checks ownership before status, result or cancel.
 */
export interface JobStore {
  get(id: string): Promise<JobRecord | undefined>;
  getByIdempotencyKey(key: string): Promise<JobRecord | undefined>;
  put(job: JobRecord): Promise<void>;
}

export class MemoryJobStore implements JobStore {
  private readonly byId = new Map<string, JobRecord>();
  private readonly byKey = new Map<string, string>();

  async get(id: string) {
    const job = this.byId.get(id);
    return job ? structuredClone(job) : undefined;
  }

  async getByIdempotencyKey(key: string) {
    const id = this.byKey.get(key);
    return id ? this.get(id) : undefined;
  }

  async put(job: JobRecord) {
    this.byId.set(job.id, structuredClone(job));
    this.byKey.set(job.idempotencyKey, job.id);
  }

  async all() {
    return [...this.byId.values()].map((job) => structuredClone(job));
  }
}
