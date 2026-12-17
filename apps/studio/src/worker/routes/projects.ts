import {
  DEFAULT_TEMPLATE_ID,
  IDEA_MAX_CHARS,
  isTemplateId,
  isVoiceId,
  voiceCue,
  type VoiceId,
  PRICING,
  PROJECT_LIST_LIMIT,
  scenarioCredits,
  ASPECT_RATIOS,
  type AspectRatio,
  type GenerationErrorCode,
  type GenerationResponse,
  type InvalidLinesError,
  type InvalidOwnError,
  type LineEdit,
  type TierId,
  type ProjectErrorCode,
  type ProjectListResponse,
  type ProjectResponse,
  type ProjectStreamEvent,
} from '@nasaq/api';
import {
  CHARACTER_IDS,
  DIALECTS,
  OWN_MODEL_ID,
  SCENARIO_MODEL_ID,
  TEMPLATES,
  applyLineEdits,
  cleanOwnInput,
  ownProblems,
  previewScenario,
  FREE_TEXT_MAX_CHARS,
  plainArabic,
  readFreeText,
  structureScenario,
  writeScenario,
  type CastMember,
  type OwnLine,
  type TextClient,
} from '@nasaq/scenario';
import { Hono, type Context } from 'hono';
import { BUDGET, sql, stagingGateway } from '../budget';
import { AuthService, type User } from '../auth/service';
import { CharacterService, type Cast } from '../characters/service';
import { MemoryOtpSender } from '../auth/otp-sender';
import { ConsentService } from '../consents/service';
import { CreditError, CreditService, SCENARIO_HOLD_PREFIX } from '../credits/service';
import { planGeneration, type PhotoLinks } from '../generations/plan';
import { GenerationError, GenerationService, generationView } from '../generations/service';
import { projectEstimate } from '../projects/estimate';
import { PhotoService } from '../photos/service';
import {
  ProjectService,
  projectView,
  templateIdOf,
  type Project,
  type ProjectPhotos,
} from '../projects/service';
import type { Secrets } from '../security';
import { sessionToken, type AuthSecrets } from './auth';
import { PHOTO_LINK_HOURS, VIDEO_LINK_HOURS, mediaLink } from './media';

/*
 * /api/projects (task 1.3): the user's idea becomes a scenario that shows up while it is written,
 * then a draft whose lines the user can change, with what it would cost to make in credits.
 * Writing a scenario costs us a few cents of Claude and the user nothing, so each account has a
 * daily number of them (pricing.json). Nothing here generates images or video.
 */

const DIALECT = DIALECTS['ar-IQ-baghdad'];
/** The writer's rules for a project's template. */
const templateOf = (project: Pick<Project, 'templateId'>) =>
  TEMPLATES[templateIdOf(project.templateId)];
/** Spend ledger group for the writer's cost (never capped, always recorded). */
export const SCENARIO_EXPERIMENT = 'scenario';
/** Spend ledger group for the small model that prepares a scenario the user wrote. */
export const OWN_EXPERIMENT = 'own-scenario';
/** Spend ledger group for the small model that reads a scenario written freely. */
export const FREE_EXPERIMENT = 'free-scenario';
/** Previews at most this often: each one is a few hundred bytes the phone has to draw. */
const PREVIEW_EVERY_MS = 250;

type Env_ = Env & AuthSecrets & Secrets;

/** The scenario writer: the gateway's text call, when the Anthropic key is set. */
export function defaultWriter(env: Env_): TextClient | null {
  if (!env.ANTHROPIC_API_KEY) return null;
  const gateway = stagingGateway(env);
  return (request) => gateway.text(SCENARIO_MODEL_ID, request);
}

/** The small model that fills in the English of a scenario the user wrote. */
export function defaultStructurer(env: Env_): TextClient | null {
  if (!env.ANTHROPIC_API_KEY) return null;
  const gateway = stagingGateway(env);
  return (request) => gateway.text(OWN_MODEL_ID, request);
}

/** The shape of POST /own's body, before its words are checked. Null when it is malformed. */
function readOwnBody(body: Record<string, unknown>) {
  const { place, characters, lines } = body;
  if (typeof place !== 'string' || !Array.isArray(characters) || !Array.isArray(lines)) return null;
  if (characters.length > CHARACTER_IDS.length || lines.length > 10) return null;
  const people: Array<
    ({ castId: string } | { name: string; description: string; voiceId?: VoiceId }) & {
      photoId?: string;
    }
  > = [];
  for (const item of characters as unknown[]) {
    const r = item as Record<string, unknown> | null;
    if (r && r.photoId !== undefined && typeof r.photoId !== 'string') return null;
    const photo = typeof r?.photoId === 'string' ? { photoId: r.photoId } : {};
    if (r && typeof r.castId === 'string') people.push({ castId: r.castId, ...photo });
    else if (
      r &&
      typeof r.name === 'string' &&
      (r.description === undefined || typeof r.description === 'string') &&
      (r.voiceId === undefined || isVoiceId(r.voiceId))
    ) {
      people.push({
        name: r.name,
        description: (r.description as string | undefined) ?? '',
        ...(isVoiceId(r.voiceId) ? { voiceId: r.voiceId } : {}),
        ...photo,
      });
    } else return null;
  }
  const said: OwnLine[] = [];
  for (const item of lines as unknown[]) {
    const r = item as Record<string, unknown> | null;
    if (!r || typeof r.line !== 'string') return null;
    if (!(CHARACTER_IDS as readonly unknown[]).includes(r.speaker)) return null;
    said.push({ speaker: r.speaker as OwnLine['speaker'], line: r.line });
  }
  return { place, people, lines: said };
}

const fail = (
  code:
    | ProjectErrorCode
    | GenerationErrorCode
    | 'NOT_CONFIGURED'
    | 'SIGNED_OUT'
    | 'INVALID_INPUT'
    | 'INVALID_CAST'
    | 'PHOTO_NOT_FOUND'
    | 'INTERNAL',
) => ({
  error: { code },
});

/** Making videos spends real money, so it stays off until the owner sets GENERATION to "live". */
export const generationLive = (env: Env) => (env.GENERATION as string) === 'live';

/** Starts the run that makes one video (the Cloudflare Workflow). */
export async function launchWorkflow(env: Env, id: string): Promise<void> {
  await env.GENERATION_WORKFLOW.create({ id, params: { id } });
}

/** A generation as the app sees it, with a fresh link to the video once it is done. */
export async function shownGeneration(
  c: Context,
  secret: string,
  g: Parameters<typeof generationView>[0],
  now: number,
) {
  if (!g.videoKey || g.hiddenAt) return generationView(g);
  const origin = new URL(c.req.url).origin;
  const sign = (key: string) => mediaLink(origin, key, secret, now, VIDEO_LINK_HOURS);
  const link = await sign(g.videoKey);
  // Parts that could not be joined: a link to each, played one after another.
  const partUrls = g.partKeys ? await Promise.all(g.partKeys.map(sign)) : undefined;
  return generationView(g, link, partUrls);
}

/** A name as typed, compared without spaces and the marks people vary. */
const nameKey = (name: string) => plainArabic(name).replace(/\s+/gu, ' ').trim();

async function bodyOf(c: Context): Promise<Record<string, unknown>> {
  const body: unknown = await c.req.json().catch(() => null);
  return body !== null && typeof body === 'object' && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};
}

export function createProjectRoutes(
  writerFor: (env: Env_) => TextClient | null = defaultWriter,
  options: {
    now?: () => number;
    launch?: (env: Env, id: string) => Promise<void>;
    /** The small model for a scenario the user wrote. */
    structurerFor?: (env: Env_) => TextClient | null;
  } = {},
) {
  const launch = options.launch ?? launchWorkflow;
  const structurerFor = options.structurerFor ?? defaultStructurer;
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
      generations: new GenerationService({ db, secret: env.AUTH_SECRET, now }),
      consents: new ConsentService({ db, now }),
      characters: new CharacterService({ db, now }),
      photos: new PhotoService({ db, store: env.MEDIA, now }),
      now,
    } as const;
  }

  type Session = Exclude<Awaited<ReturnType<typeof session>>, { error: unknown }>;

  async function view(c: Context, s: Session, user: User, project: Project) {
    const estimate = project.scenario
      ? {
          tiers: projectEstimate(
            { ...project, scenario: project.scenario },
            PRICING,
            BUDGET.perExperimentUsd,
          ),
          balance: await s.credits.balance(user.id),
        }
      : undefined;
    const latest = await s.generations.latestFor(project.id);
    return {
      ...projectView(project, templateOf(project), estimate),
      ...(latest
        ? { generation: await shownGeneration(c, s.env.AUTH_SECRET!, latest, s.now()) }
        : {}),
    };
  }

  projects.post('/', async (c) => {
    const s = await session(c);
    if ('error' in s) return s.error;
    const body = await bodyOf(c);
    const idea = typeof body.idea === 'string' ? body.idea.replace(/\s+/gu, ' ').trim() : '';
    if (!idea || idea.length > IDEA_MAX_CHARS) return c.json(fail('INVALID_IDEA'), 400);
    const templateId = body.templateId ?? DEFAULT_TEMPLATE_ID;
    // A scenario written freely comes only through /text.
    if (!isTemplateId(templateId) || templateId === 'free') {
      return c.json(fail('INVALID_TEMPLATE'), 400);
    }
    const template = TEMPLATES[templateId];
    const castIds = body.castIds ?? [];
    if (
      !Array.isArray(castIds) ||
      !castIds.every((id) => typeof id === 'string') ||
      castIds.length > template.characters.max
    ) {
      return c.json(fail('INVALID_CAST'), 400);
    }
    const cast = await s.characters.cast(s.user.id, castIds as string[]);
    if (!cast) return c.json(fail('INVALID_CAST'), 400);
    // Nothing of theirs goes to an AI provider before they agree (plan section 10).
    if (!(await s.consents.hasAi(s.user.id))) return c.json(fail('CONSENT_REQUIRED'), 403);
    const write = writerFor(s.env);
    if (!write) return c.json(fail('NOT_CONFIGURED'), 503);
    if ((await s.projects.writtenToday(s.user.id)) >= PRICING.scenarioDailyLimit) {
      return c.json(fail('TOO_MANY_SCENARIOS'), 429);
    }
    // A ready-made scenario is paid for (his decision, 15 Dec 2026): hold the most it can cost,
    // charge its real cost × markup once written, and give it all back if nothing was written.
    const holdId = `${SCENARIO_HOLD_PREFIX}${crypto.randomUUID()}`;
    try {
      await s.credits.hold(s.user.id, PRICING.scenarioHoldCredits, holdId);
    } catch (err) {
      if (err instanceof CreditError && err.code === 'INSUFFICIENT_CREDITS') {
        return c.json(fail('INSUFFICIENT_CREDITS'), 402);
      }
      throw err;
    }
    const settleHold = async (written: boolean, costUsd: number) => {
      try {
        if (written) await s.credits.settle(holdId, scenarioCredits(costUsd));
        else await s.credits.release(holdId);
      } catch (err) {
        // Closed already (a retry): the ledger stays as it is.
        if (!(err instanceof CreditError && err.code === 'HOLD_CLOSED')) throw err;
      }
    };

    const id = await s.projects.start({
      userId: s.user.id,
      idea,
      templateId: template.id,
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
          template,
          experiment: SCENARIO_EXPERIMENT,
          cast: cast.map((member) => member.member),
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
        await settleHold(outcome.kind === 'scenario', outcome.costUsd);
        if (outcome.kind === 'scenario') {
          await s.projects.finish(id, { status: 'draft', scenario: outcome.scenario }, spend);
          // The first video of a saved character sets how it looks in every later one.
          for (const [i, member] of cast.entries()) {
            const drawn = outcome.scenario.characters.find((ch) => ch.id === (i ? 'b' : 'a'));
            if (drawn) await s.characters.keepLook(s.user.id, member, drawn.look);
          }
        } else if (outcome.kind === 'refused') {
          await s.projects.finish(id, { status: 'refused', reason: outcome.reason }, spend);
        } else {
          console.error('Scenario failed', outcome.reason, outcome.issues);
          await s.projects.finish(id, { status: 'failed' }, spend);
        }
        const project = await s.projects.get(s.user.id, id);
        if (!project) throw new Error('The project went missing while it was written');
        const shown = await view(c, s, s.user, project);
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
        await settleHold(false, 0).catch((e) => console.error('Scenario hold not released', e));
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

  /*
   * Task 1.12b: a scenario the user wrote themselves, free for them. Their words are checked
   * first, for nothing; then the small model fills in the English and the draft comes back whole
   * (a few seconds, so no stream). Its cost is added to the price of the video.
   */
  projects.post('/own', async (c) => {
    const s = await session(c);
    if ('error' in s) return s.error;
    const body = await bodyOf(c);
    const templateId = body.templateId ?? DEFAULT_TEMPLATE_ID;
    if (!isTemplateId(templateId) || templateId === 'free') {
      return c.json(fail('INVALID_TEMPLATE'), 400);
    }
    const template = TEMPLATES[templateId];
    const read = readOwnBody(body);
    if (!read) return c.json(fail('INVALID_INPUT'), 400);

    const castIds = read.people.flatMap((p) => ('castId' in p ? [p.castId] : []));
    const cast = await s.characters.cast(s.user.id, castIds);
    if (!cast) return c.json(fail('INVALID_CAST'), 400);
    const photoIds = read.people.flatMap((p) => (p.photoId ? [p.photoId] : []));
    if (photoIds.length > 0 && !(await s.photos.owned(s.user.id, photoIds))) {
      return c.json(fail('PHOTO_NOT_FOUND'), 404);
    }
    // The person in place i is character CHARACTER_IDS[i] in the scenario.
    const photos: ProjectPhotos = Object.fromEntries(
      read.people.flatMap((p, i) => (p.photoId ? [[CHARACTER_IDS[i]!, p.photoId]] : [])),
    );
    const saved: Array<Cast | undefined> = [];
    const members: CastMember[] = read.people.map((p) => {
      if ('castId' in p) {
        const found = cast.find((member) => member.id === p.castId)!;
        saved.push(found);
        return found.member;
      }
      saved.push(undefined);
      return {
        name: p.name,
        description: p.description,
        style: 'realistic',
        ...(p.voiceId ? { voice: voiceCue(p.voiceId) } : {}),
      };
    });
    const own = cleanOwnInput({ place: read.place, characters: members, lines: read.lines });
    const problems = ownProblems(template, own);
    if (problems.length > 0) {
      return c.json<InvalidOwnError>({ error: { code: 'INVALID_OWN', problems } }, 400);
    }
    // Nothing of theirs goes to an AI provider before they agree (plan section 10).
    if (!(await s.consents.hasAi(s.user.id))) return c.json(fail('CONSENT_REQUIRED'), 403);
    const structure = structurerFor(s.env);
    if (!structure) return c.json(fail('NOT_CONFIGURED'), 503);
    if ((await s.projects.writtenToday(s.user.id)) >= PRICING.scenarioDailyLimit) {
      return c.json(fail('TOO_MANY_SCENARIOS'), 429);
    }

    const id = await s.projects.start({
      userId: s.user.id,
      // With no place, the first line says what the video is.
      idea: own.place || own.lines[0]!.line,
      templateId: template.id,
      dialectId: DIALECT.id,
      source: 'own',
      photos,
    });
    const started = Date.now();
    let outcome;
    try {
      outcome = await structureScenario(own, structure, {
        dialect: DIALECT,
        template,
        experiment: OWN_EXPERIMENT,
      });
    } catch (err) {
      console.error('Preparing a scenario broke', err);
      await s.projects.finish(id, { status: 'failed' }, { costUsd: 0, ms: Date.now() - started });
      return c.json(fail('SCENARIO_FAILED'), 502);
    }
    if (outcome.kind === 'invalid') {
      // Checked above already: only a change between the two checks gets here.
      await s.projects.finish(id, { status: 'failed' }, { costUsd: 0, ms: Date.now() - started });
      return c.json<InvalidOwnError>(
        { error: { code: 'INVALID_OWN', problems: outcome.problems } },
        400,
      );
    }
    const spend = { costUsd: outcome.costUsd, ms: Date.now() - started };
    if (outcome.kind === 'scenario') {
      await s.projects.finish(id, { status: 'draft', scenario: outcome.scenario }, spend);
      // The first video of a saved character sets how it looks in every later one.
      for (const [i, member] of saved.entries()) {
        const drawn = outcome.scenario.characters.find((ch) => ch.id === CHARACTER_IDS[i]);
        if (member && drawn) await s.characters.keepLook(s.user.id, member, drawn.look);
      }
    } else if (outcome.kind === 'refused') {
      await s.projects.finish(id, { status: 'refused', reason: outcome.reason }, spend);
    } else {
      console.error('Preparing a scenario failed', outcome.reason, outcome.issues);
      await s.projects.finish(id, { status: 'failed' }, spend);
    }
    const project = await s.projects.get(s.user.id, id);
    if (!project) throw new Error('The project went missing while it was prepared');
    const shown = await view(c, s, s.user, project);
    if (outcome.kind === 'scenario') return c.json<ProjectResponse>({ project: shown }, 201);
    return outcome.kind === 'refused'
      ? c.json({ error: { code: 'SCENARIO_REFUSED', project: shown } }, 422)
      : c.json({ error: { code: 'SCENARIO_FAILED', project: shown } }, 502);
  });

  /*
   * A scenario written freely (the owner's decision, 16 Dec 2026: any text, no limits; what the
   * video costs is charged to the user). The small model reads it into people and scenes, the
   * spoken lines kept word for word, and the video is made part by part. A photo goes with a
   * person by the name the text gives them; a name that matches a saved character keeps its look.
   */
  projects.post('/text', async (c) => {
    const s = await session(c);
    if ('error' in s) return s.error;
    const body = await bodyOf(c);
    const text = typeof body.text === 'string' ? body.text.replace(/\r\n?/gu, '\n').trim() : '';
    if (!text || text.length > FREE_TEXT_MAX_CHARS) return c.json(fail('INVALID_INPUT'), 400);
    const given = body.photos ?? [];
    if (!Array.isArray(given) || given.length > CHARACTER_IDS.length) {
      return c.json(fail('INVALID_INPUT'), 400);
    }
    const photosByName = new Map<string, string>();
    for (const item of given as unknown[]) {
      const r = item as Record<string, unknown> | null;
      if (!r || typeof r.name !== 'string' || typeof r.photoId !== 'string') {
        return c.json(fail('INVALID_INPUT'), 400);
      }
      photosByName.set(nameKey(r.name), r.photoId);
    }
    if (photosByName.size > 0 && !(await s.photos.owned(s.user.id, [...photosByName.values()]))) {
      return c.json(fail('PHOTO_NOT_FOUND'), 404);
    }
    // Nothing of theirs goes to an AI provider before they agree (plan section 10).
    if (!(await s.consents.hasAi(s.user.id))) return c.json(fail('CONSENT_REQUIRED'), 403);
    const read = structurerFor(s.env);
    if (!read) return c.json(fail('NOT_CONFIGURED'), 503);
    if ((await s.projects.writtenToday(s.user.id)) >= PRICING.scenarioDailyLimit) {
      return c.json(fail('TOO_MANY_SCENARIOS'), 429);
    }

    // Saved characters, so a name the user wrote keeps the look it already has.
    const savedCast = await s.characters.everyone(s.user.id);
    const template = TEMPLATES.free;
    const id = await s.projects.start({
      userId: s.user.id,
      idea: text.replace(/\s+/gu, ' ').slice(0, IDEA_MAX_CHARS),
      templateId: template.id,
      dialectId: DIALECT.id,
      source: 'own',
    });
    const started = Date.now();
    let outcome;
    try {
      outcome = await readFreeText(text, read, {
        dialect: DIALECT,
        template,
        saved: savedCast.map((ch) => ch.member),
        experiment: FREE_EXPERIMENT,
      });
    } catch (err) {
      console.error('Reading a free scenario broke', err);
      await s.projects.finish(id, { status: 'failed' }, { costUsd: 0, ms: Date.now() - started });
      return c.json(fail('SCENARIO_FAILED'), 502);
    }
    const spend = { costUsd: outcome.costUsd, ms: Date.now() - started };
    if (outcome.kind === 'scenario') {
      const photos: ProjectPhotos = Object.fromEntries(
        outcome.scenario.characters.flatMap((ch) => {
          const photoId = photosByName.get(nameKey(ch.name));
          return photoId ? [[ch.id, photoId]] : [];
        }),
      );
      await s.projects.setPhotos(id, photos);
      await s.projects.finish(id, { status: 'draft', scenario: outcome.scenario }, spend);
      // The first video of a saved character sets how it looks in every later one.
      for (const member of savedCast) {
        const drawn = outcome.scenario.characters.find(
          (ch) => nameKey(ch.name) === nameKey(member.member.name),
        );
        if (drawn) await s.characters.keepLook(s.user.id, member, drawn.look);
      }
    } else if (outcome.kind === 'refused') {
      await s.projects.finish(id, { status: 'refused', reason: outcome.reason }, spend);
    } else {
      console.error('Reading a free scenario failed', outcome.reason, outcome.issues);
      await s.projects.finish(id, { status: 'failed' }, spend);
    }
    const project = await s.projects.get(s.user.id, id);
    if (!project) throw new Error('The project went missing while it was read');
    const shown = await view(c, s, s.user, project);
    if (outcome.kind === 'scenario') return c.json<ProjectResponse>({ project: shown }, 201);
    return outcome.kind === 'refused'
      ? c.json({ error: { code: 'SCENARIO_REFUSED', project: shown } }, 422)
      : c.json({ error: { code: 'SCENARIO_FAILED', project: shown } }, 502);
  });

  projects.get('/', async (c) => {
    const s = await session(c);
    if ('error' in s) return s.error;
    const [projects, videos] = await Promise.all([
      s.projects.list(s.user.id, PROJECT_LIST_LIMIT),
      s.generations.latestDoneKeys(s.user.id),
    ]);
    const origin = new URL(c.req.url).origin;
    const now = s.now();
    return c.json<ProjectListResponse>({
      projects: await Promise.all(
        projects.map(async (p) => {
          const key = videos.get(p.id);
          if (!key) return p;
          return {
            ...p,
            videoUrl: await mediaLink(origin, key, s.env.AUTH_SECRET!, now, VIDEO_LINK_HOURS),
          };
        }),
      ),
    });
  });

  projects.get('/:id', async (c) => {
    const s = await session(c);
    if ('error' in s) return s.error;
    const project = await s.projects.get(s.user.id, c.req.param('id'));
    if (!project) return c.json(fail('PROJECT_NOT_FOUND'), 404);
    return c.json<ProjectResponse>({ project: await view(c, s, s.user, project) });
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
    const result = applyLineEdits(project.scenario, lines, templateOf(project));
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
      project: await view(c, s, s.user, { ...project, scenario: result.scenario }),
    });
  });

  /*
   * Task 1.4: holds the tier's credits and starts the run that makes the video. The credits are
   * charged when the video is saved and all given back if it fails.
   */
  projects.post('/:id/generate', async (c) => {
    const s = await session(c);
    if ('error' in s) return s.error;
    if (!generationLive(s.env)) return c.json(fail('GENERATION_PAUSED'), 503);
    const body = await bodyOf(c);
    const tier = PRICING.tiers.find((t) => t.id === body.tier)?.id as TierId | undefined;
    if (!tier) return c.json(fail('INVALID_TIER'), 400);
    // Music only when the user asks for it (the owner's decision); it costs the same.
    if (body.music !== undefined && typeof body.music !== 'boolean') {
      return c.json(fail('INVALID_INPUT'), 400);
    }
    const music = body.music === true;
    // The frame's shape: tall unless the user picks square or wide.
    if (
      body.aspectRatio !== undefined &&
      !ASPECT_RATIOS.includes(body.aspectRatio as AspectRatio)
    ) {
      return c.json(fail('INVALID_INPUT'), 400);
    }
    const aspectRatio = (body.aspectRatio as AspectRatio | undefined) ?? '9:16';
    if (!(await s.consents.hasAi(s.user.id))) return c.json(fail('CONSENT_REQUIRED'), 403);
    const project = await s.projects.get(s.user.id, c.req.param('id'));
    if (!project) return c.json(fail('PROJECT_NOT_FOUND'), 404);
    if (project.status !== 'draft' || !project.scenario) return c.json(fail('NOT_READY'), 409);

    // The photos the user gave, as links the image model can open for a few hours.
    const photoIds = Object.values(project.photos ?? {}).filter((id): id is string => !!id);
    const owned = photoIds.length > 0 ? await s.photos.owned(s.user.id, photoIds) : [];
    if (!owned) return c.json(fail('PHOTO_NOT_FOUND'), 409);
    const origin = new URL(c.req.url).origin;
    const links: PhotoLinks = {};
    for (const [person, photoId] of Object.entries(project.photos ?? {})) {
      const photo = owned.find((p) => p.id === photoId);
      if (!photo) continue;
      links[person] = await mediaLink(
        origin,
        photo.key,
        s.env.AUTH_SECRET!,
        s.now(),
        PHOTO_LINK_HOURS,
      );
    }
    const dialect = DIALECTS[project.dialectId as keyof typeof DIALECTS] ?? DIALECT;
    const plan = planGeneration(
      project.scenario,
      dialect,
      tier,
      { music, aspectRatio },
      PRICING,
      links,
    );
    const estimate = projectEstimate(
      { ...project, scenario: project.scenario },
      PRICING,
      BUDGET.perExperimentUsd,
    ).find((t) => t.id === tier)!;
    // Over the most one video may spend: refused before any credit is held or model called.
    if (estimate.overLimit) return c.json(fail('OVER_LIMIT'), 422);
    const credits = estimate.credits;
    let generation;
    try {
      generation = await s.generations.start({
        userId: s.user.id,
        projectId: project.id,
        credits,
        plan,
      });
    } catch (err) {
      if (err instanceof GenerationError) {
        return err.code === 'INSUFFICIENT_CREDITS'
          ? c.json(fail('INSUFFICIENT_CREDITS'), 402)
          : c.json(fail('ALREADY_RUNNING'), 409);
      }
      throw err;
    }
    try {
      await launch(s.env, generation.id);
    } catch (err) {
      console.error('Starting a generation failed', err);
      await s.generations.fail(generation.id, 'internal');
      return c.json(fail('INTERNAL'), 500);
    }
    return c.json<GenerationResponse>(
      { generation: await shownGeneration(c, s.env.AUTH_SECRET!, generation, s.now()) },
      202,
    );
  });

  return projects;
}
