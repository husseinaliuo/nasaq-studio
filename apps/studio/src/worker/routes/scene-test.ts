import { GatewayError, SqlJobStore, isTerminal, type JobRecord } from '@nasaq/gateway';
import {
  DIALECTS,
  SCENARIO_MODEL_ID,
  SCENE_TEST,
  TEMPLATES,
  sceneImagePrompt,
  scenePrompt,
  sceneSeconds,
  writeScenario,
  type Scenario,
} from '@nasaq/scenario';
import { Hono } from 'hono';
import { spendView, sql, stagingGateway } from '../budget';
import type { Secrets } from '../security';
import { jobView, keepLinks, storeOutputs } from './dialect-test';

/*
 * The connected-scene test (after 0.7): the scenario writer writes one two-person scene, Soul 2
 * draws both people in one frame, then each model makes the whole scene in ONE multi-shot
 * request. Every paid request goes through the gateway's budget. Links stay private.
 */

export const sceneTest = new Hono<{ Bindings: Env }>();

const SCENARIO_KEY = `tests/${SCENE_TEST.id}/scenario.json`;
const PARTS = ['image', 'kling', 'wan', 'kling45', 'minimax'] as const;
type Part = (typeof PARTS)[number];

interface VideoPart {
  modelId: string;
  min: number;
  max: number;
  steps?: readonly number[];
  resolution?: '480p' | '720p';
}

/** Each video part: its model, the lengths it takes, and the resolution it runs at. */
const VIDEO: Record<Exclude<Part, 'image'>, VideoPart> = {
  kling: { modelId: 'hf-kling-3.0-std-i2v', min: 3, max: 15, resolution: '720p' },
  wan: { modelId: 'hf-wan-2.6-i2v', min: 5, max: 15, steps: [5, 10, 15] },
  kling45: { modelId: 'hf-kling-4.5-preview-i2v', min: 3, max: 45, resolution: '480p' },
  minimax: { modelId: 'hf-minimax-h3-highspeed-i2v', min: 4, max: 15 },
};
const experimentOf = (part: Part) => `${SCENE_TEST.id}-${part}`;

async function partOf(c: { req: { json: () => Promise<unknown> } }) {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  const part = body?.part;
  return {
    part:
      typeof part === 'string' && (PARTS as readonly string[]).includes(part)
        ? (part as Part)
        : null,
    resolution: body?.resolution === '480p' ? ('480p' as const) : ('720p' as const),
    force: body?.force === true,
  };
}

async function savedScenario(env: Env): Promise<Scenario | null> {
  const object = await env.MEDIA.get(SCENARIO_KEY);
  return object ? ((await object.json()) as Scenario) : null;
}

/** Seconds from sending to the finished file, for the speed comparison. */
const timing = (job: JobRecord) =>
  isTerminal(job.status)
    ? Math.round((Date.parse(job.updatedAt) - Date.parse(job.createdAt)) / 1000)
    : null;

sceneTest.post('/write', async (c) => {
  const env = c.env as Env & Secrets;
  if (!env.ANTHROPIC_API_KEY) {
    return c.json({ error: { code: 'MISSING_SECRET', name: 'ANTHROPIC_API_KEY' } }, 503);
  }
  const { force } = await partOf(c);
  const existing = force ? null : await savedScenario(env);
  c.header('Cache-Control', 'no-store');
  if (existing)
    return c.json({
      kind: 'scenario',
      saved: true,
      scenario: existing,
      seconds: sceneSeconds(existing),
    });
  const gateway = stagingGateway(env);
  const outcome = await writeScenario(SCENE_TEST.idea, (r) => gateway.text(SCENARIO_MODEL_ID, r), {
    dialect: DIALECTS['ar-IQ-baghdad'],
    template: TEMPLATES.tahshish,
    experiment: `${SCENE_TEST.id}-write`,
  });
  if (outcome.kind !== 'scenario') return c.json(outcome, 422);
  await env.MEDIA.put(SCENARIO_KEY, JSON.stringify(outcome.scenario), {
    httpMetadata: { contentType: 'application/json' },
  });
  return c.json({
    kind: 'scenario',
    saved: false,
    costUsd: outcome.costUsd,
    scenario: outcome.scenario,
    seconds: sceneSeconds(outcome.scenario),
  });
});

sceneTest.post('/start', async (c) => {
  const env = c.env as Env & Secrets;
  if (!env.HF_API_KEY)
    return c.json({ error: { code: 'MISSING_SECRET', name: 'HF_API_KEY' } }, 503);
  const { part, resolution } = await partOf(c);
  if (!part)
    return c.json(
      { error: { code: 'INVALID_INPUT', expected: `{"part": ${PARTS.join(' | ')}}` } },
      400,
    );
  const scenario = await savedScenario(env);
  if (!scenario)
    return c.json({ error: { code: 'NEEDS_SCENARIO', message: 'Run write first.' } }, 409);

  const gateway = stagingGateway(env);
  const store = new SqlJobStore(sql(env));
  const seconds = sceneSeconds(scenario);
  let request;
  if (part === 'image') {
    request = {
      modelId: 'hf-soul-2',
      idempotencyKey: `${SCENE_TEST.id}:image`,
      input: {
        prompt: sceneImagePrompt(scenario),
        resolution: '720p' as const,
        aspectRatio: '9:16' as const,
      },
    };
  } else {
    const image = await store.getByIdempotencyKey(`${SCENE_TEST.id}:image`);
    const imageUrl =
      image?.status === 'completed'
        ? image.outputs.find((o) => o.kind === 'image')?.url
        : undefined;
    if (!imageUrl)
      return c.json({ error: { code: 'NEEDS_IMAGE', message: 'Run the image part first.' } }, 409);
    const video = VIDEO[part];
    const fit = Math.min(video.max, Math.max(video.min, seconds));
    const durationS = video.steps ? (video.steps.find((s) => s >= fit) ?? video.max) : fit;
    const res = video.resolution ?? resolution;
    request = {
      modelId: video.modelId,
      idempotencyKey: `${SCENE_TEST.id}:${part}:${res}:${durationS}s`,
      input: {
        prompt: scenePrompt(scenario, DIALECTS['ar-IQ-baghdad']),
        imageUrl,
        durationS,
        resolution: res,
        withAudio: true,
        multiShots: true,
        aspectRatio: '9:16' as const,
      },
    };
  }
  c.header('Cache-Control', 'no-store');
  try {
    const job = await gateway.submit({ ...request, experiment: experimentOf(part) });
    return c.json({ part, job: jobView(job), spend: await spendView(env) });
  } catch (err) {
    if (!(err instanceof GatewayError)) throw err;
    return c.json(
      { part, refused: { code: err.code, message: err.message }, spend: await spendView(env) },
      422,
    );
  }
});

sceneTest.post('/check', async (c) => {
  const env = c.env as Env & Secrets;
  if (!env.HF_API_KEY)
    return c.json({ error: { code: 'MISSING_SECRET', name: 'HF_API_KEY' } }, 503);
  const { part } = await partOf(c);
  if (!part)
    return c.json(
      { error: { code: 'INVALID_INPUT', expected: `{"part": ${PARTS.join(' | ')}}` } },
      400,
    );
  const gateway = stagingGateway(env);
  const store = new SqlJobStore(sql(env));
  const origin = new URL(c.req.url).origin;
  const jobs = [];
  for (const saved of await store.byExperiment(experimentOf(part))) {
    let job = saved;
    if (!isTerminal(job.status)) {
      try {
        job = await gateway.refresh(job.id);
      } catch (err) {
        if (!(err instanceof GatewayError)) throw err;
      }
    }
    if (job.status === 'completed' && !job.storedKeys?.length)
      job = await storeOutputs(env, store, job);
    await keepLinks(env, origin, job);
    jobs.push({ ...jobView(job), seconds: timing(job) });
  }
  const done =
    jobs.length > 0 &&
    jobs.every((j) => isTerminal(j.status) && (j.status !== 'completed' || j.files > 0));
  c.header('Cache-Control', 'no-store');
  return c.json({ part, done, jobs, spend: await spendView(env) });
});
