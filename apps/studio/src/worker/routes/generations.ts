import {
  isReportReason,
  REPORT_NOTE_MAX,
  type GenerationResponse,
  type ReportResponse,
  type VideoListResponse,
} from '@nasaq/api';
import { Hono } from 'hono';
import { sql } from '../budget';
import { MemoryOtpSender } from '../auth/otp-sender';
import { AuthService } from '../auth/service';
import { ReportService } from '../generations/reports';
import { GenerationService } from '../generations/service';
import { sessionToken, type AuthSecrets } from './auth';
import { shownGeneration } from './projects';

/* /api/generations (task 1.4): where one of the user's videos is, with a fresh link once done. */

export function createGenerationRoutes(options: { now?: () => number } = {}) {
  const generations = new Hono<{ Bindings: Env }>();

  /** "My videos": every video of the user's that is done or still being made, newest first. */
  generations.get('/', async (c) => {
    const env = c.env as Env & AuthSecrets;
    c.header('Cache-Control', 'no-store');
    if (!env.AUTH_SECRET) return c.json({ error: { code: 'NOT_CONFIGURED' } }, 503);
    const db = sql(env);
    const auth = new AuthService({ db, sender: new MemoryOtpSender(), secret: env.AUTH_SECRET });
    const user = await auth.userOf(sessionToken(c));
    if (!user) return c.json({ error: { code: 'SIGNED_OUT' } }, 401);
    const now = options.now ?? Date.now;
    const service = new GenerationService({ db, secret: env.AUTH_SECRET, now });
    const at = now();
    const videos = await Promise.all(
      (await service.listFor(user.id)).map(async ({ generation, title }) => ({
        generation: await shownGeneration(c, env.AUTH_SECRET!, generation, at),
        ...(title ? { title } : {}),
      })),
    );
    return c.json<VideoListResponse>({ videos });
  });

  generations.get('/:id', async (c) => {
    const env = c.env as Env & AuthSecrets;
    c.header('Cache-Control', 'no-store');
    if (!env.AUTH_SECRET) return c.json({ error: { code: 'NOT_CONFIGURED' } }, 503);
    const db = sql(env);
    const auth = new AuthService({ db, sender: new MemoryOtpSender(), secret: env.AUTH_SECRET });
    const user = await auth.userOf(sessionToken(c));
    if (!user) return c.json({ error: { code: 'SIGNED_OUT' } }, 401);
    const now = options.now ?? Date.now;
    const service = new GenerationService({ db, secret: env.AUTH_SECRET, now });
    const generation = await service.get(user.id, c.req.param('id'));
    if (!generation) return c.json({ error: { code: 'GENERATION_NOT_FOUND' } }, 404);
    return c.json<GenerationResponse>({
      generation: await shownGeneration(c, env.AUTH_SECRET, generation, now()),
    });
  });

  /** The "report" button: anyone who can see the video can report it (only its owner, for now). */
  generations.post('/:id/report', async (c) => {
    const env = c.env as Env & AuthSecrets;
    if (!env.AUTH_SECRET) return c.json({ error: { code: 'NOT_CONFIGURED' } }, 503);
    const db = sql(env);
    const auth = new AuthService({ db, sender: new MemoryOtpSender(), secret: env.AUTH_SECRET });
    const user = await auth.userOf(sessionToken(c));
    if (!user) return c.json({ error: { code: 'SIGNED_OUT' } }, 401);
    const body = (await c.req.json().catch(() => null)) as {
      reason?: unknown;
      note?: unknown;
    } | null;
    const note = typeof body?.note === 'string' ? body.note.trim() : undefined;
    if (
      !isReportReason(body?.reason) ||
      (body?.note !== undefined && typeof body.note !== 'string') ||
      (note !== undefined && note.length > REPORT_NOTE_MAX)
    ) {
      return c.json({ error: { code: 'INVALID_REPORT' } }, 400);
    }
    const now = options.now ?? Date.now;
    const service = new GenerationService({ db, secret: env.AUTH_SECRET, now });
    const generation = await service.get(user.id, c.req.param('id'));
    if (!generation) return c.json({ error: { code: 'GENERATION_NOT_FOUND' } }, 404);
    const report = await new ReportService({ db, now }).report({
      reporterId: user.id,
      generationId: generation.id,
      reason: body.reason,
      ...(note ? { note } : {}),
    });
    return c.json<ReportResponse>({ report }, 201);
  });

  return generations;
}
