import { GatewayError, SqlJobStore, isTerminal, type JobRecord } from '@nasaq/gateway';
import {
  CHARACTERS_EXPERIMENT,
  DIALECTS,
  DIALECT_TEST,
  characterKey,
  experimentRequests,
} from '@nasaq/scenario';
import { Hono } from 'hono';
import { spendView, sql, stagingGateway } from '../budget';
import type { Secrets } from '../security';
import { LINK_HOURS, mediaLink } from './media';

/*
 * Test 0.7 on staging, one experiment (part) at a time, started by the owner from the
 * "Dialect test (0.7)" workflow. Every request goes through the gateway, so it is priced,
 * checked against the budget and written to the ledger before it is sent. Starting the same
 * experiment again sends nothing twice (each request has a fixed idempotency key).
 */

export const dialectTest = new Hono<{ Bindings: Env }>();

const EXPERIMENTS = DIALECT_TEST.experiments.map((e) => e.id);

async function experimentOf(c: { req: { json: () => Promise<unknown> } }) {
  const body: unknown = await c.req.json().catch(() => null);
  const experiment =
    body !== null && typeof body === 'object' ? (body as Record<string, unknown>).experiment : null;
  return typeof experiment === 'string' && EXPERIMENTS.includes(experiment) ? experiment : null;
}

const invalid = () => ({
  error: { code: 'INVALID_INPUT', expected: `{"experiment": one of ${EXPERIMENTS.join(', ')}}` },
});

/** Which line or character a job is, from its fixed key ("0.7:line-3:...", "0.7:character:a"). */
function describeJob(job: JobRecord) {
  const line = /:line-(\d+):/.exec(job.idempotencyKey)?.[1];
  const characterId = /:character:([a-z])$/.exec(job.idempotencyKey)?.[1];
  const found = line ? DIALECT_TEST.lines.find((l) => l.n === Number(line)) : undefined;
  const speaker = DIALECT_TEST.characters.find((c) => c.id === (found?.speaker ?? characterId));
  return {
    ...(found ? { line: found.n, text: found.line, tests: found.tests } : {}),
    ...(speaker ? { character: speaker.name } : {}),
  };
}

const EXTENSIONS: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
};

/** Copies a finished job's files to R2 right away: the provider's links expire after 7 days. */
export async function storeOutputs(
  env: Env,
  store: SqlJobStore,
  job: JobRecord,
): Promise<JobRecord> {
  const keys: string[] = [];
  for (const [i, output] of job.outputs.entries()) {
    const response = await fetch(output.url);
    if (!response.ok) return job; // Tried again at the next check.
    const type = (response.headers.get('content-type') ?? '').split(';')[0]!.trim();
    const extension = EXTENSIONS[type] ?? (output.kind === 'video' ? 'mp4' : 'png');
    const key = `tests/${job.experiment}/${job.id}-${i + 1}.${extension}`;
    await env.MEDIA.put(key, await response.arrayBuffer(), {
      httpMetadata: { contentType: type || (output.kind === 'video' ? 'video/mp4' : 'image/png') },
    });
    keys.push(key);
  }
  const stored = { ...job, storedKeys: keys, updatedAt: new Date().toISOString() };
  await store.put(stored);
  return stored;
}

/**
 * What the workflow sees of a job. It never holds a link to a file: the run pages of the
 * repository are public, so links go to the private database instead (keepLinks).
 */
export function jobView(job: JobRecord, note?: string) {
  return {
    id: job.id,
    key: job.idempotencyKey,
    modelId: job.modelId,
    ...describeJob(job),
    status: job.status,
    costUsd: job.costUsd,
    costSource: job.costSource,
    ...(job.error ? { error: `${job.error.code}: ${job.error.message}` } : {}),
    ...(job.fallbackSkipped ? { fallbackSkipped: job.fallbackSkipped } : {}),
    ...(note ? { note } : {}),
    files: job.storedKeys?.length ?? 0,
  };
}

/**
 * Writes a fresh link (LINK_HOURS hours) to each stored file of a job into review_links, in the
 * staging database. Only the owner's tools read that table; nothing prints it.
 */
export async function keepLinks(env: Env & Secrets, origin: string, job: JobRecord) {
  if (!env.STAGING_RUN_TOKEN || !job.storedKeys?.length) return;
  const now = Date.now();
  const expiresAt = new Date(now + LINK_HOURS * 3600 * 1000).toISOString();
  for (const key of job.storedKeys) {
    const url = await mediaLink(origin, key, env.STAGING_RUN_TOKEN, now);
    await sql(env)
      .prepare(
        `INSERT INTO review_links (r2_key, experiment, job_id, url, expires_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT (r2_key) DO UPDATE SET
           url = excluded.url, expires_at = excluded.expires_at, updated_at = excluded.updated_at`,
      )
      .bind(key, job.experiment ?? '', job.id, url, expiresAt, new Date(now).toISOString())
      .run();
  }
}

dialectTest.post('/start', async (c) => {
  const env = c.env as Env & Secrets;
  if (!env.HF_API_KEY) {
    return c.json({ error: { code: 'MISSING_SECRET', name: 'HF_API_KEY' } }, 503);
  }
  const experiment = await experimentOf(c);
  if (!experiment) return c.json(invalid(), 400);

  const store = new SqlJobStore(sql(env));
  const imageUrls: Record<string, string> = {};
  if (experiment !== CHARACTERS_EXPERIMENT) {
    for (const character of DIALECT_TEST.characters) {
      const job = await store.getByIdempotencyKey(characterKey(character.id));
      const url =
        job?.status === 'completed' ? job.outputs.find((o) => o.kind === 'image')?.url : undefined;
      if (!url) {
        return c.json(
          {
            error: {
              code: 'NEEDS_CHARACTERS',
              message: `Run ${CHARACTERS_EXPERIMENT} first, and wait until both images are done.`,
            },
          },
          409,
        );
      }
      imageUrls[character.id] = url;
    }
  }

  const gateway = stagingGateway(env);
  const requests = experimentRequests(
    DIALECT_TEST,
    experiment,
    DIALECTS['ar-IQ-baghdad'],
    imageUrls,
  );
  const jobs = [];
  let refused: { key: string; code: string; message: string } | null = null;
  for (const request of requests) {
    try {
      const job = await gateway.submit({
        modelId: request.modelId,
        input: request.input,
        idempotencyKey: request.key,
        experiment,
      });
      jobs.push(jobView(job));
    } catch (err) {
      if (!(err instanceof GatewayError)) throw err;
      // A refusal (budget, price) stops the experiment here; what was sent keeps running.
      refused = { key: request.key, code: err.code, message: err.message };
      break;
    }
  }
  c.header('Cache-Control', 'no-store');
  return c.json({ env: env.APP_ENV, experiment, jobs, refused, spend: await spendView(env) });
});

dialectTest.post('/check', async (c) => {
  const env = c.env as Env & Secrets;
  if (!env.HF_API_KEY) {
    return c.json({ error: { code: 'MISSING_SECRET', name: 'HF_API_KEY' } }, 503);
  }
  const experiment = await experimentOf(c);
  if (!experiment) return c.json(invalid(), 400);

  const gateway = stagingGateway(env);
  const store = new SqlJobStore(sql(env));
  const origin = new URL(c.req.url).origin;
  const views = [];
  for (const saved of await store.byExperiment(experiment)) {
    let job = saved;
    let note: string | undefined;
    if (!isTerminal(job.status)) {
      try {
        job = await gateway.refresh(job.id);
      } catch (err) {
        if (!(err instanceof GatewayError)) throw err;
        note = `Could not ask for its status this time: ${err.code}: ${err.message}`;
      }
    }
    if (job.status === 'completed' && !job.storedKeys?.length)
      job = await storeOutputs(env, store, job);
    await keepLinks(env, origin, job);
    views.push(jobView(job, note));
  }
  const done =
    views.length > 0 &&
    views.every((v) => isTerminal(v.status) && (v.status !== 'completed' || v.files > 0));
  c.header('Cache-Control', 'no-store');
  return c.json({ env: env.APP_ENV, experiment, done, jobs: views, spend: await spendView(env) });
});
