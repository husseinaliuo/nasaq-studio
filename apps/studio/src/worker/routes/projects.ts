import {
  IDEA_MAX_CHARS,
  PRICING,
  PROJECT_LIST_LIMIT,
  type InvalidLinesError,
  type LineEdit,
  type ProjectErrorCode,
  type ProjectListResponse,
  type ProjectResponse,
  type ProjectStreamEvent,
} from '@nasaq/api';
import {
  DIALECTS,
  SCENARIO_MODEL_ID,
  TEMPLATES,
  applyLineEdits,
  previewScenario,
  writeScenario,
  type TextClient,
} from '@nasaq/scenario';
import { Hono, type Context } from 'hono';
import { sql, stagingGateway } from '../budget';
import { AuthService, type User } from '../auth/service';
import { MemoryOtpSender } from '../auth/otp-sender';
import { CreditService } from '../credits/service';
import { estimateCredits } from '../projects/estimate';
import { ProjectService, projectView, type Project } from '../projects/service';
import type { Secrets } from '../security';
import { sessionToken, type AuthSecrets } from './auth';

/*
 * /api/projects (task 1.3): the user's idea becomes a scenario that shows up while it is written,
 * then a draft whose lines the user can change, with what it would cost to make in credits.
 * Writing a scenario costs us a few cents of Claude and the user nothing, so each account has a
 * daily number of them (pricing.json). Nothing here generates images or video.
 */

const DIALECT = DIALECTS['ar-IQ-baghdad'];
const TEMPLATE = TEMPLATES.tahshish;
/** Spend ledger group for the writer's cost (never capped, always recorded). */
export const SCENARIO_EXPERIMENT = 'scenario';
/** Previews at most this often: each one is a few hundred bytes the phone has to draw. */
const PREVIEW_EVERY_MS = 250;

type Env_ = Env & AuthSecrets & Secrets;

/** The scenario writer: the gateway's text call, when the Anthropic key is set. */
export function defaultWriter(env: Env_): TextClient | null {
  if (!env.ANTHROPIC_API_KEY) return null;
  const gateway = stagingGateway(env);
  return (request) => gateway.text(SCENARIO_MODEL_ID, request);
}

const fail = (code: ProjectErrorCode | 'NOT_CONFIGURED' | 'SIGNED_OUT' | 'INVALID_INPUT') => ({
  error: { code },
});

async function bodyOf(c: Context): Promise<Record<string, unknown>> {
  const body: unknown = await c.req.json().catch(() => null);
  return body !== null && typeof body === 'object' && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};
}

export function createProjectRoutes(
  writerFor: (env: Env_) => TextClient | null = defaultWriter,
  options: { now?: () => number } = {},
) {
  const projects = new Hono<{ Bindings: Env }>();

  /** The signed-in user and the services, or the error answer to send. */
  async function session(c: Context) {
    const env = c.env as Env_;
    c.header('Cache-Control', 'no-store');
    if (!env.AUTH_SECRET) return { error: c.json(fail('NOT_CONFIGURED'), 503) } as const;
    const db = sql(env);
    const auth = new AuthService({ db, sender: new MemoryOtpSender(), secret: env.AUTH_SECRET });
    const user = await auth.userOf(sessionToken(c));
    if (!user) return { error: c.json(fail('SIGNED_OUT'), 401) } as const;
    const now = options.now ?? Date.now;
    return {
      env,
      user,
      projects: new ProjectService({ db, now }),
      credits: new CreditService({ db, secret: env.AUTH_SECRET, now }),
    } as const;
  }

  async function view(credits: CreditService, user: User, project: Project) {
    const estimate = project.scenario
      ? { tiers: estimateCredits(project.scenario), balance: await credits.balance(user.id) }
      : undefined;
    return projectView(project, TEMPLATE, estimate);
  }

  projects.post('/', async (c) => {
    const s = await session(c);
    if ('error' in s) return s.error;
    const body = await bodyOf(c);
    const idea = typeof body.idea === 'string' ? body.idea.replace(/\s+/gu, ' ').trim() : '';
    if (!idea || idea.length > IDEA_MAX_CHARS) return c.json(fail('INVALID_IDEA'), 400);
    const write = writerFor(s.env);
    if (!write) return c.json(fail('NOT_CONFIGURED'), 503);
    if ((await s.projects.writtenToday(s.user.id)) >= PRICING.scenarioDailyLimit) {
      return c.json(fail('TOO_MANY_SCENARIOS'), 429);
    }

    const id = await s.projects.start({
      userId: s.user.id,
      idea,
      templateId: TEMPLATE.id,
      dialectId: DIALECT.id,
    });
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
    const writer = writable.getWriter();
    const encoder = new TextEncoder();
    // The user may leave the screen: the scenario is still written and saved for them.
    let open = true;
    const send = async (event: ProjectStreamEvent) => {
      if (!open) return;
      try {
        await writer.write(encoder.encode(`${JSON.stringify(event)}\n`));
      } catch {
        open = false;
      }
    };

    const work = (async () => {
      await send({ type: 'started', id });
      const started = Date.now();
      let text = '';
      let answer = 1;
      let lastShown = '';
      let lastAt = 0;
      const showPreview = async (force = false) => {
        const at = Date.now();
        if (!force && at - lastAt < PREVIEW_EVERY_MS) return;
        const preview = previewScenario(text);
        const key = JSON.stringify(preview);
        if (key === lastShown) return;
        lastShown = key;
        lastAt = at;
        await send({ type: 'preview', answer, ...preview });
      };
      let pending = Promise.resolve();
      try {
        const outcome = await writeScenario(idea, write, {
          dialect: DIALECT,
          template: TEMPLATE,
          experiment: SCENARIO_EXPERIMENT,
          onText: (n, delta) => {
            if (n !== answer) {
              answer = n;
              text = '';
              lastShown = '';
              lastAt = 0;
            }
            text += delta;
            pending = pending.then(() => showPreview());
          },
        });
        await pending;
        await showPreview(true);
        const spend = { costUsd: outcome.costUsd, ms: Date.now() - started };
        if (outcome.kind === 'scenario') {
          await s.projects.finish(id, { status: 'draft', scenario: outcome.scenario }, spend);
        } else if (outcome.kind === 'refused') {
          await s.projects.finish(id, { status: 'refused', reason: outcome.reason }, spend);
        } else {
          console.error('Scenario failed', outcome.reason, outcome.issues);
          await s.projects.finish(id, { status: 'failed' }, spend);
        }
        const project = await s.projects.get(s.user.id, id);
        if (!project) throw new Error('The project went missing while it was written');
        const shown = await view(s.credits, s.user, project);
        if (outcome.kind === 'scenario') await send({ type: 'done', project: shown });
        else {
          await send({
            type: 'error',
            code: outcome.kind === 'refused' ? 'SCENARIO_REFUSED' : 'SCENARIO_FAILED',
            project: shown,
          });
        }
      } catch (err) {
        console.error('Scenario writing broke', err);
        await s.projects.finish(id, { status: 'failed' }, { costUsd: 0, ms: Date.now() - started });
        await send({ type: 'error', code: 'SCENARIO_FAILED' });
      } finally {
        if (open) await writer.close().catch(() => undefined);
      }
    })();
    try {
      c.executionCtx.waitUntil(work);
    } catch {
      // No execution context (tests): the stream itself keeps the work going.
    }

    return new Response(readable, {
      headers: {
        'content-type': 'application/x-ndjson; charset=utf-8',
        'cache-control': 'no-store',
        // Ask proxies not to hold the lines back.
        'x-accel-buffering': 'no',
      },
    });
  });

  projects.get('/', async (c) => {
    const s = await session(c);
    if ('error' in s) return s.error;
    return c.json<ProjectListResponse>({
      projects: await s.projects.list(s.user.id, PROJECT_LIST_LIMIT),
    });
  });

  projects.get('/:id', async (c) => {
    const s = await session(c);
    if ('error' in s) return s.error;
    const project = await s.projects.get(s.user.id, c.req.param('id'));
    if (!project) return c.json(fail('PROJECT_NOT_FOUND'), 404);
    return c.json<ProjectResponse>({ project: await view(s.credits, s.user, project) });
  });

  projects.patch('/:id/lines', async (c) => {
    const s = await session(c);
    if ('error' in s) return s.error;
    const body = await bodyOf(c);
    const raw = Array.isArray(body.lines) ? (body.lines as unknown[]) : null;
    const lines: LineEdit[] | null =
      raw && raw.length > 0 && raw.length <= 20
        ? raw.flatMap((item) => {
            const r = item as Record<string, unknown> | null;
            return r && Number.isInteger(r.n) && typeof r.line === 'string'
              ? [{ n: r.n as number, line: r.line }]
              : [];
          })
        : null;
    if (!lines || lines.length !== raw!.length) return c.json(fail('INVALID_INPUT'), 400);

    const project = await s.projects.get(s.user.id, c.req.param('id'));
    if (!project) return c.json(fail('PROJECT_NOT_FOUND'), 404);
    if (project.status !== 'draft' || !project.scenario) {
      return c.json(fail('NOT_EDITABLE'), 409);
    }
    const result = applyLineEdits(project.scenario, lines, TEMPLATE);
    if (result.kind === 'invalid') {
      return c.json<InvalidLinesError>(
        { error: { code: 'INVALID_LINES', problems: result.problems } },
        400,
      );
    }
    if (result.changed.length > 0) {
      const saved = await s.projects.saveScenario(s.user.id, project.id, result.scenario);
      if (!saved) return c.json(fail('NOT_EDITABLE'), 409);
    }
    return c.json<ProjectResponse>({
      project: await view(s.credits, s.user, { ...project, scenario: result.scenario }),
    });
  });

  return projects;
}
