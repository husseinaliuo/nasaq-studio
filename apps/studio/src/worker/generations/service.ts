import {
  VIDEO_LIST_LIMIT,
  type GenerationFailure,
  type GenerationStatus,
  type GenerationView,
  type TierId,
} from '@nasaq/api';
import {
  type AspectRatio,
  isTerminal,
  type JobRecord,
  type SqlDatabase,
  type SubmitRequest,
} from '@nasaq/gateway';
import { CreditError, CreditService } from '../credits/service';
import { t } from '@nasaq/i18n';
import type { PushMessage } from '../push/service';
import { joinPlan, type Source } from './join';
import type { GenerationPlan } from './plan';

/*
 * Generations (task 1.4). start() holds the credits and writes the row; the workflow then moves
 * it through image → video → saving with the runner below, one small step at a time, so each
 * step can be retried on its own. done charges the hold; failed gives every credit back.
 */

export class GenerationError extends Error {
  constructor(readonly code: 'INSUFFICIENT_CREDITS' | 'ALREADY_RUNNING') {
    super(code);
  }
}

export interface Row {
  id: string;
  project_id: string;
  user_id: string;
  tier: TierId;
  status: GenerationStatus;
  credits: number;
  image_model: string;
  video_model: string;
  resolution: '480p' | '720p' | '1080p';
  aspect_ratio: AspectRatio;
  seconds: number;
  image_prompt: string;
  video_prompt: string;
  reference_urls_json: string | null;
  image_job_id: string | null;
  video_job_id: string | null;
  video_key: string | null;
  failure: GenerationFailure | null;
  cost_usd: number;
  created_at: string;
  finished_at: string | null;
  hidden_at: string | null;
  part_keys_json: string | null;
}

export interface Generation {
  id: string;
  projectId: string;
  userId: string;
  tier: TierId;
  status: GenerationStatus;
  credits: number;
  imageModel: string;
  videoModel: string;
  resolution: Row['resolution'];
  /** The frame's shape: tall, square or wide. */
  aspectRatio: AspectRatio;
  seconds: number;
  imagePrompt: string;
  videoPrompt: string;
  /** Links to the photos the first frame is drawn from, if the user gave any. */
  referenceUrls?: string[];
  imageJobId?: string;
  videoJobId?: string;
  videoKey?: string;
  failure?: GenerationFailure;
  costUsd: number;
  createdAt: string;
  finishedAt?: string;
  hiddenAt?: string;
  /** Set only when the parts could not be joined: each part's file, in order. */
  partKeys?: string[];
}

export const fromRow = (r: Row): Generation => ({
  id: r.id,
  projectId: r.project_id,
  userId: r.user_id,
  tier: r.tier,
  status: r.status,
  credits: r.credits,
  imageModel: r.image_model,
  videoModel: r.video_model,
  resolution: r.resolution,
  aspectRatio: r.aspect_ratio ?? '9:16',
  seconds: r.seconds,
  imagePrompt: r.image_prompt,
  videoPrompt: r.video_prompt,
  ...(r.reference_urls_json
    ? { referenceUrls: JSON.parse(r.reference_urls_json) as string[] }
    : {}),
  ...(r.image_job_id ? { imageJobId: r.image_job_id } : {}),
  ...(r.video_job_id ? { videoJobId: r.video_job_id } : {}),
  ...(r.video_key ? { videoKey: r.video_key } : {}),
  ...(r.failure ? { failure: r.failure } : {}),
  costUsd: r.cost_usd,
  createdAt: r.created_at,
  ...(r.finished_at ? { finishedAt: r.finished_at } : {}),
  ...(r.hidden_at ? { hiddenAt: r.hidden_at } : {}),
  ...(r.part_keys_json ? { partKeys: JSON.parse(r.part_keys_json) as string[] } : {}),
});

interface PartRow {
  n: number;
  frame_from: number;
  image_model: string;
  seconds: number;
  image_prompt: string;
  video_prompt: string;
  reference_urls_json: string | null;
  image_job_id: string | null;
  video_job_id: string | null;
  video_key: string | null;
  cost_usd: number;
}

/** One part of a generation: its own first frame (or a shared one) and its own video request. */
export interface GenerationPart {
  n: number;
  frameFrom: number;
  imageModel: string;
  seconds: number;
  imagePrompt: string;
  videoPrompt: string;
  referenceUrls?: string[];
  imageJobId?: string;
  videoJobId?: string;
  videoKey?: string;
  costUsd: number;
  /** A generation started before parts: its one part lives in its own row. */
  legacy: boolean;
}

const partFromRow = (r: PartRow): GenerationPart => ({
  n: r.n,
  frameFrom: r.frame_from,
  imageModel: r.image_model,
  seconds: r.seconds,
  imagePrompt: r.image_prompt,
  videoPrompt: r.video_prompt,
  ...(r.reference_urls_json
    ? { referenceUrls: JSON.parse(r.reference_urls_json) as string[] }
    : {}),
  ...(r.image_job_id ? { imageJobId: r.image_job_id } : {}),
  ...(r.video_job_id ? { videoJobId: r.video_job_id } : {}),
  ...(r.video_key ? { videoKey: r.video_key } : {}),
  costUsd: r.cost_usd,
  legacy: false,
});

const legacyPart = (g: Generation): GenerationPart => ({
  n: 1,
  frameFrom: 1,
  imageModel: g.imageModel,
  seconds: g.seconds,
  imagePrompt: g.imagePrompt,
  videoPrompt: g.videoPrompt,
  ...(g.referenceUrls ? { referenceUrls: g.referenceUrls } : {}),
  ...(g.imageJobId ? { imageJobId: g.imageJobId } : {}),
  ...(g.videoJobId ? { videoJobId: g.videoJobId } : {}),
  costUsd: 0,
  legacy: true,
});

/**
 * What the app sees. The prompts and the models stay on the server. partUrls: when the parts
 * could not be joined, a link to each, in order (videoUrl is the first).
 */
export function generationView(
  g: Generation,
  videoUrl?: string,
  partUrls?: string[],
): GenerationView {
  const shown = !!videoUrl && g.status === 'done' && !g.hiddenAt;
  return {
    id: g.id,
    projectId: g.projectId,
    tier: g.tier,
    aspectRatio: g.aspectRatio,
    seconds: g.seconds,
    status: g.status,
    credits: g.credits,
    ...(g.failure ? { failure: g.failure } : {}),
    ...(g.hiddenAt ? { removed: true as const } : {}),
    ...(shown ? { videoUrl } : {}),
    ...(shown && partUrls && partUrls.length > 1 ? { partUrls } : {}),
    createdAt: g.createdAt,
    ...(g.finishedAt ? { finishedAt: g.finishedAt } : {}),
  };
}

export interface GenerationDeps {
  db: SqlDatabase;
  /** AUTH_SECRET, for the credit service. */
  secret: string;
  now?: () => number;
}

export class GenerationService {
  private readonly now: () => number;
  protected readonly credits: CreditService;

  constructor(protected readonly d: GenerationDeps) {
    this.now = d.now ?? Date.now;
    this.credits = new CreditService({ db: d.db, secret: d.secret, now: this.now });
  }

  protected iso() {
    return new Date(this.now()).toISOString();
  }

  /**
   * Holds the credits and writes the row, in that order: a hold without a row is given back
   * here, and a row always has its hold. Refuses a second video of the same project at once.
   */
  async start(p: {
    userId: string;
    projectId: string;
    credits: number;
    plan: GenerationPlan;
  }): Promise<Generation> {
    if (await this.activeFor(p.projectId)) throw new GenerationError('ALREADY_RUNNING');
    const id = crypto.randomUUID();
    try {
      await this.credits.hold(p.userId, p.credits, id);
    } catch (err) {
      if (err instanceof CreditError && err.code === 'INSUFFICIENT_CREDITS') {
        throw new GenerationError('INSUFFICIENT_CREDITS');
      }
      throw err;
    }
    const at = this.iso();
    const { plan } = p;
    try {
      await this.d.db
        .prepare(
          `INSERT INTO generations (id, project_id, user_id, tier, status, credits, image_model,
             video_model, resolution, seconds, image_prompt, video_prompt, reference_urls_json,
             aspect_ratio, created_at, updated_at)
           VALUES (?1, ?2, ?3, ?4, 'queued', ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?13, ?14, ?12, ?12)`,
        )
        .bind(
          id,
          p.projectId,
          p.userId,
          plan.tier,
          p.credits,
          plan.imageModel,
          plan.videoModel,
          plan.resolution,
          plan.seconds,
          plan.imagePrompt,
          plan.videoPrompt,
          at,
          plan.referenceUrls?.length ? JSON.stringify(plan.referenceUrls) : null,
          plan.aspectRatio,
        )
        .run();
    } catch (err) {
      // Another start won the race for this project (the unique index): give this hold back.
      await this.credits.release(id);
      if (await this.activeFor(p.projectId)) throw new GenerationError('ALREADY_RUNNING');
      throw err;
    }
    try {
      for (const part of plan.parts) {
        await this.d.db
          .prepare(
            `INSERT INTO generation_parts (generation_id, n, frame_from, image_model, seconds,
               image_prompt, video_prompt, reference_urls_json)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
          )
          .bind(
            id,
            part.n,
            part.frameFrom,
            part.imageModel,
            part.seconds,
            part.imagePrompt,
            part.videoPrompt,
            part.referenceUrls?.length ? JSON.stringify(part.referenceUrls) : null,
          )
          .run();
      }
    } catch (err) {
      // A generation without all its parts can't be made: every credit goes back.
      await this.fail(id, 'internal');
      throw err;
    }
    return (await this.byId(id))!;
  }

  /** The parts of a generation, in order. One started before parts is its own only part. */
  async partsOf(g: Generation): Promise<GenerationPart[]> {
    const { results } = await this.d.db
      .prepare('SELECT * FROM generation_parts WHERE generation_id = ?1 ORDER BY n')
      .bind(g.id)
      .all<PartRow>();
    return results.length > 0 ? results.map(partFromRow) : [legacyPart(g)];
  }

  protected async setPart(
    id: string,
    part: GenerationPart,
    changes: Partial<Pick<PartRow, 'image_job_id' | 'video_job_id' | 'video_key' | 'cost_usd'>>,
  ) {
    if (part.legacy) {
      const { image_job_id, video_job_id } = changes;
      await this.set(id, {
        ...(image_job_id ? { image_job_id } : {}),
        ...(video_job_id ? { video_job_id } : {}),
      });
      return;
    }
    const fields = Object.keys(changes);
    if (fields.length === 0) return;
    const assignments = fields.map((f, i) => `${f} = ?${i + 3}`).join(', ');
    await this.d.db
      .prepare(`UPDATE generation_parts SET ${assignments} WHERE generation_id = ?1 AND n = ?2`)
      .bind(id, part.n, ...Object.values(changes))
      .run();
  }

  async byId(id: string): Promise<Generation | null> {
    const row = await this.d.db
      .prepare('SELECT * FROM generations WHERE id = ?1')
      .bind(id)
      .first<Row>();
    return row ? fromRow(row) : null;
  }

  /** One of the user's generations; someone else's reads as not found. */
  async get(userId: string, id: string): Promise<Generation | null> {
    const g = await this.byId(id);
    return g && g.userId === userId ? g : null;
  }

  /**
   * "My videos": the user's videos that are done or still being made, newest first, with the
   * title of the scenario each came from. Failed and hidden ones are left out.
   */
  async listFor(
    userId: string,
    limit = VIDEO_LIST_LIMIT,
  ): Promise<{ generation: Generation; title?: string }[]> {
    const { results } = await this.d.db
      .prepare(
        `SELECT g.*, json_extract(p.scenario_json, '$.title') AS project_title
           FROM generations g JOIN projects p ON p.id = g.project_id
          WHERE g.user_id = ?1 AND g.status <> 'failed' AND g.hidden_at IS NULL
          ORDER BY g.created_at DESC, g.rowid DESC LIMIT ?2`,
      )
      .bind(userId, limit)
      .all<Row & { project_title: string | null }>();
    return results.map((r) => ({
      generation: fromRow(r),
      ...(r.project_title ? { title: r.project_title } : {}),
    }));
  }

  /**
   * For the library: the file of each project's newest finished video that is not hidden, by
   * project id. Projects without a finished video are not in it.
   */
  async latestDoneKeys(userId: string): Promise<Map<string, string>> {
    const { results } = await this.d.db
      .prepare(
        `SELECT project_id, video_key FROM (
           SELECT project_id, video_key,
                  ROW_NUMBER() OVER (
                    PARTITION BY project_id ORDER BY created_at DESC, rowid DESC
                  ) AS rn
             FROM generations
            WHERE user_id = ?1 AND status = 'done' AND hidden_at IS NULL AND video_key IS NOT NULL
         ) WHERE rn = 1`,
      )
      .bind(userId)
      .all<{ project_id: string; video_key: string }>();
    return new Map(results.map((r) => [r.project_id, r.video_key]));
  }

  /** The project's newest generation, running or finished. */
  async latestFor(projectId: string): Promise<Generation | null> {
    const row = await this.d.db
      .prepare(
        'SELECT * FROM generations WHERE project_id = ?1 ORDER BY created_at DESC, rowid DESC LIMIT 1',
      )
      .bind(projectId)
      .first<Row>();
    return row ? fromRow(row) : null;
  }

  private async activeFor(projectId: string): Promise<boolean> {
    const row = await this.d.db
      .prepare(
        "SELECT 1 AS yes FROM generations WHERE project_id = ?1 AND status NOT IN ('done', 'failed')",
      )
      .bind(projectId)
      .first<{ yes: number }>();
    return !!row;
  }

  /** Every stored video of a user, so deleting the account can remove the files too. */
  async videoKeysOf(userId: string): Promise<string[]> {
    const { results } = await this.d.db
      .prepare(
        `SELECT video_key FROM generations WHERE user_id = ?1 AND video_key IS NOT NULL
         UNION
         SELECT p.video_key FROM generation_parts p JOIN generations g ON g.id = p.generation_id
         WHERE g.user_id = ?1 AND p.video_key IS NOT NULL`,
      )
      .bind(userId)
      .all<{ video_key: string }>();
    return results.map((r) => r.video_key);
  }

  /**
   * Gives every credit back and marks it failed. Safe to call twice and after it ended: only
   * the first call on a running generation changes anything.
   */
  async fail(id: string, failure: GenerationFailure): Promise<void> {
    const at = this.iso();
    const changed = await this.d.db
      .prepare(
        `UPDATE generations SET status = 'failed', failure = ?2, updated_at = ?3, finished_at = ?3
         WHERE id = ?1 AND status NOT IN ('done', 'failed')`,
      )
      .bind(id, failure, at)
      .run();
    if (changed.meta.changes === 1) await this.closeHold(() => this.credits.release(id));
  }

  /**
   * The video is saved: charges the hold. Only the first call changes anything. partKeys: the
   * parts, when they could not be joined into one file.
   */
  protected async finish(
    id: string,
    videoKey: string,
    costUsd: number,
    partKeys?: string[],
  ): Promise<void> {
    const at = this.iso();
    const changed = await this.d.db
      .prepare(
        `UPDATE generations SET status = 'done', video_key = ?2, cost_usd = ?3, updated_at = ?4,
           finished_at = ?4, part_keys_json = ?5
         WHERE id = ?1 AND status NOT IN ('done', 'failed')`,
      )
      .bind(id, videoKey, costUsd, at, partKeys ? JSON.stringify(partKeys) : null)
      .run();
    if (changed.meta.changes === 1) {
      const g = await this.byId(id);
      await this.closeHold(() => this.credits.settle(id, g!.credits));
    }
  }

  /** A retried step may find the hold already closed: that is the outcome it wanted. */
  private async closeHold(close: () => Promise<void>) {
    try {
      await close();
    } catch (err) {
      if (err instanceof CreditError && err.code === 'HOLD_CLOSED') return;
      throw err;
    }
  }

  protected async set(
    id: string,
    changes: Partial<Pick<Row, 'status' | 'image_job_id' | 'video_job_id' | 'cost_usd'>>,
  ) {
    const fields = Object.keys(changes);
    const values = Object.values(changes);
    const assignments = fields.map((f, i) => `${f} = ?${i + 3}`).join(', ');
    await this.d.db
      .prepare(
        `UPDATE generations SET ${assignments}, updated_at = ?2
         WHERE id = ?1 AND status NOT IN ('done', 'failed')`,
      )
      .bind(id, this.iso(), ...values)
      .run();
  }
}

/** The gateway calls the runner uses (the real Gateway, or a fake in tests). */
export interface MediaGateway {
  submit(request: SubmitRequest): Promise<JobRecord>;
  refresh(jobId: string): Promise<JobRecord>;
  cancel(jobId: string): Promise<JobRecord>;
}

/** Where finished videos are kept (R2). */
export interface VideoStore {
  put(
    key: string,
    value: ArrayBuffer | ReadableStream,
    options?: { httpMetadata?: { contentType?: string } },
  ): Promise<unknown>;
  head(key: string): Promise<{ size: number } | null>;
  get(
    key: string,
    options: { range: { offset: number; length: number } },
  ): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
  delete(keys: string | string[]): Promise<unknown>;
}

/** Makes a stream of a known length, so storage can take it without holding it all (R2). */
export type FixedStream = (length: number) => {
  readable: ReadableStream;
  writable: WritableStream;
};

export type CheckResult = 'pending' | 'done' | GenerationFailure;

/** Sends a notification to every phone of a user (PushService). */
export interface PushSender {
  send(userId: string, message: PushMessage): Promise<number>;
}

export interface RunnerDeps extends GenerationDeps {
  gateway: MediaGateway;
  store: VideoStore;
  fetch?: typeof fetch;
  push?: PushSender;
  /** FixedLengthStream in the Worker. Without it the joined file is built in memory. */
  fixedStream?: FixedStream;
}

/** The spend ledger groups each generation's model costs under its own name, with this start. */
export const VIDEO_EXPERIMENT_PREFIX = 'gen:';
export const experimentOf = (id: string) => `${VIDEO_EXPERIMENT_PREFIX}${id}`;
export const videoKeyOf = (id: string) => `videos/${id}.mp4`;
export const partKeyOf = (id: string, n: number) => `videos/${id}/part-${n}.mp4`;

/** The idempotency key of a part's request: a retry never pays twice. */
const requestKey = (id: string, kind: 'image' | 'video', part: GenerationPart) =>
  part.legacy ? `${id}:${kind}` : `${id}:${kind}:${part.n}`;

function failureOf(job: JobRecord): GenerationFailure {
  return job.status === 'blocked' ? 'blocked' : 'provider_failed';
}

/** The steps of one generation. Each is safe to run again: the workflow retries them. */
export class GenerationRunner extends GenerationService {
  constructor(private readonly r: RunnerDeps) {
    super(r);
  }

  private async must(id: string): Promise<Generation> {
    const g = await this.byId(id);
    if (!g) throw new Error(`Unknown generation ${id}`);
    return g;
  }

  /**
   * Sends the first frame of every part that draws its own (parts with the same place and
   * people share one). The same idempotency key means a retry never pays twice.
   */
  async startImage(id: string): Promise<void> {
    const g = await this.must(id);
    if (g.status !== 'queued' && g.status !== 'image') return;
    for (const part of await this.partsOf(g)) {
      if (part.frameFrom !== part.n || part.imageJobId) continue;
      const job = await this.r.gateway.submit({
        modelId: part.imageModel,
        idempotencyKey: requestKey(id, 'image', part),
        experiment: experimentOf(id),
        input: {
          prompt: part.imagePrompt,
          resolution: '720p',
          aspectRatio: g.aspectRatio,
          ...(part.referenceUrls?.length ? { referenceUrls: part.referenceUrls } : {}),
        },
      });
      await this.setPart(id, part, { image_job_id: job.id });
    }
    await this.set(id, { status: 'image' });
  }

  /** Sends every part's video, each from its first frame. */
  async startVideo(id: string): Promise<void> {
    const g = await this.must(id);
    if (g.status !== 'image' && g.status !== 'video') return;
    const parts = await this.partsOf(g);
    for (const part of parts) {
      if (part.videoJobId) continue;
      const framePart = parts.find((p) => p.n === part.frameFrom);
      if (!framePart?.imageJobId) throw new Error(`Generation ${id}: part ${part.n} has no frame`);
      const image = await this.r.gateway.refresh(framePart.imageJobId);
      const imageUrl = image.outputs.find((o) => o.kind === 'image')?.url;
      if (!imageUrl) throw new Error(`Generation ${id}: the first frame has no image`);
      const job = await this.r.gateway.submit({
        modelId: g.videoModel,
        idempotencyKey: requestKey(id, 'video', part),
        experiment: experimentOf(id),
        input: {
          prompt: part.videoPrompt,
          imageUrl,
          durationS: part.seconds,
          resolution: g.resolution,
          withAudio: true,
          multiShots: true,
          aspectRatio: g.aspectRatio,
        },
      });
      await this.setPart(id, part, { video_job_id: job.id });
    }
    await this.set(id, { status: 'video' });
  }

  /** The requests of one kind, one per part that has one. */
  private jobsOf(parts: readonly GenerationPart[], kind: 'image' | 'video') {
    return kind === 'image'
      ? parts.filter((p) => p.frameFrom === p.n).map((p) => p.imageJobId)
      : parts.map((p) => p.videoJobId);
  }

  /** Asks the models once how their parts are going: done when every part is. */
  async check(id: string, kind: 'image' | 'video'): Promise<CheckResult> {
    const g = await this.must(id);
    if (g.status === 'failed') return g.failure ?? 'internal';
    let result: CheckResult = 'done';
    for (const jobId of this.jobsOf(await this.partsOf(g), kind)) {
      if (!jobId) return 'internal';
      const job = await this.r.gateway.refresh(jobId);
      if (!isTerminal(job.status)) {
        result = 'pending';
        continue;
      }
      if (job.status !== 'completed') return failureOf(job);
      if (!job.outputs.some((o) => o.kind === kind)) return 'provider_failed';
    }
    return result;
  }

  /** Took too long: stops the models' bills where it can, and gives the credits back. */
  async timeOut(id: string, kind: 'image' | 'video'): Promise<void> {
    const g = await this.must(id);
    for (const jobId of this.jobsOf(await this.partsOf(g), kind)) {
      if (jobId) await this.r.gateway.cancel(jobId).catch(() => undefined);
    }
    await this.fail(id, 'timed_out');
  }

  /** How many parts the video has (the workflow saves each in its own step). */
  async partCount(id: string): Promise<number> {
    return (await this.partsOf(await this.must(id))).length;
  }

  /**
   * Copies one part's video into our storage (the model's link expires). A video of one part
   * goes straight where the finished video is kept.
   */
  async savePart(id: string, n: number): Promise<void> {
    const g = await this.must(id);
    if (g.status === 'done' || g.status === 'failed') return;
    const parts = await this.partsOf(g);
    const part = parts.find((p) => p.n === n);
    if (!part) throw new Error(`Generation ${id} has no part ${n}`);
    await this.set(id, { status: 'saving' });
    if (part.videoKey) return;
    const video = await this.r.gateway.refresh(part.videoJobId!);
    const image = part.frameFrom === part.n ? await this.r.gateway.refresh(part.imageJobId!) : null;
    const url = video.outputs.find((o) => o.kind === 'video')?.url;
    if (!url) throw new Error(`Generation ${id}: part ${n} has no video`);
    const response = await (this.r.fetch ?? fetch)(url);
    if (!response.ok || !response.body) {
      throw new Error(`Generation ${id}: fetching part ${n} answered ${response.status}`);
    }
    const key = parts.length === 1 ? videoKeyOf(id) : partKeyOf(id, n);
    await this.r.store.put(key, await response.arrayBuffer(), {
      httpMetadata: { contentType: 'video/mp4' },
    });
    if (!part.legacy) {
      await this.setPart(id, part, {
        video_key: key,
        cost_usd: (image?.costUsd ?? 0) + video.costUsd,
      });
    }
  }

  /**
   * Joins the saved parts into one file and charges the hold. When the parts can't be joined
   * (the model coded them differently), they are kept and the app plays them one after another.
   */
  async save(id: string): Promise<void> {
    const g = await this.must(id);
    if (g.status === 'done' || g.status === 'failed') return;
    const parts = await this.partsOf(g);
    const [first] = parts;
    if (first?.legacy) {
      // A generation started before parts: one video, its cost read from the models.
      if (!(await this.r.store.head(videoKeyOf(id)))) await this.savePart(id, 1);
      const video = await this.r.gateway.refresh(first.videoJobId!);
      const image = await this.r.gateway.refresh(first.imageJobId!);
      await this.finish(id, videoKeyOf(id), image.costUsd + video.costUsd);
      return;
    }
    for (const part of parts) if (!part.videoKey) await this.savePart(id, part.n);
    const saved = await this.partsOf(g);
    const cost = saved.reduce((sum, p) => sum + p.costUsd, 0);
    if (saved.length === 1) {
      await this.finish(id, videoKeyOf(id), cost);
      return;
    }
    const keys = saved.map((p) => p.videoKey!);
    const joined = await this.join(keys, videoKeyOf(id));
    if (!joined.ok) {
      console.warn(`Generation ${id}: the parts were kept apart (${joined.reason})`);
      await this.finish(id, keys[0]!, cost, keys);
      return;
    }
    await this.finish(id, videoKeyOf(id), cost);
    await this.r.store.delete(keys).catch(() => undefined);
  }

  /** Writes the joined file, reading only the ranges it needs from each part. */
  private async join(
    keys: string[],
    to: string,
  ): Promise<{ ok: true } | { ok: false; reason: string }> {
    const store = this.r.store;
    const sources: Source[] = [];
    for (const key of keys) {
      const head = await store.head(key);
      if (!head) return { ok: false, reason: `${key} is missing` };
      sources.push({
        size: head.size,
        read: async (offset, length) => {
          const body = await store.get(key, { range: { offset, length } });
          if (!body) throw new Error(`${key} is missing`);
          return new Uint8Array(await body.arrayBuffer());
        },
      });
    }
    const plan = await joinPlan(sources);
    if (!plan.ok) return plan;
    const options = { httpMetadata: { contentType: 'video/mp4' } };
    const write = async (sink: (chunk: Uint8Array) => Promise<void>) => {
      for (const piece of plan.pieces) {
        if (piece.kind === 'bytes') {
          await sink(piece.bytes);
          continue;
        }
        // In slices, so a long part never sits in memory whole.
        const slice = 8 * 1024 * 1024;
        for (let at = 0; at < piece.length; at += slice) {
          const length = Math.min(slice, piece.length - at);
          await sink(await sources[piece.part]!.read(piece.offset + at, length));
        }
      }
    };
    if (this.r.fixedStream) {
      const { readable, writable } = this.r.fixedStream(plan.size);
      const writer = writable.getWriter();
      const put = store.put(to, readable, options);
      try {
        await write((chunk) => writer.write(chunk));
        await writer.close();
      } catch (err) {
        await writer.abort(err).catch(() => undefined);
        throw err;
      }
      await put;
      return { ok: true };
    }
    const out = new Uint8Array(plan.size);
    let at = 0;
    await write(async (chunk) => {
      out.set(chunk, at);
      at += chunk.length;
    });
    await store.put(to, out.buffer, options);
    return { ok: true };
  }

  /**
   * Tells the user's phones that the video is ready, or that it failed and the credits are back.
   * The message holds no words of the user's scenario, only where to go when it is tapped.
   */
  async notify(id: string): Promise<void> {
    if (!this.r.push) return;
    const g = await this.must(id);
    if (g.status !== 'done' && g.status !== 'failed') return;
    const which = g.status === 'done' ? 'push.videoReady' : 'push.videoFailed';
    await this.r.push.send(g.userId, {
      title: t(`${which}.title`),
      body: t(`${which}.body`),
      data: { kind: 'generation', projectId: g.projectId, generationId: id },
    });
  }
}
