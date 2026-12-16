import { PRICING } from '@nasaq/api';
import { Hono } from 'hono';
import { hmac } from '../auth/service';
import { sql } from '../budget';
import { GenerationService } from '../generations/service';
import { tierCostUsd } from '../projects/estimate';
import { ProjectService } from '../projects/service';
import { createProjectRoutes } from './projects';

/**
 * Staging only, behind STAGING_RUN_TOKEN (mounted under /internal): makes one short sample
 * video for the app's own template cards, as the owner, through the same routes his phone
 * uses. A session lives for this call alone, inside the worker, and is revoked at the end,
 * so no token ever leaves it. A scenario whose fast video would cost more than maxUsd is
 * written but not made.
 */
const SESSION_MINUTES = 15;
const DEFAULT_MAX_USD = 0.95;
const iso = (ms: number) => new Date(ms).toISOString();

type Body = { userId?: unknown; text?: unknown; maxUsd?: unknown };

export function createSampleVideoRoutes(routes: Hono = createProjectRoutes() as unknown as Hono) {
  const sampleVideo = new Hono<{ Bindings: Env }>();

  sampleVideo.post('/', async (c) => {
    const env = c.env as Env & { AUTH_SECRET?: string };
    if (!env.AUTH_SECRET) return c.json({ error: { code: 'NOT_CONFIGURED' } }, 503);
    const body = (await c.req.json().catch(() => ({}))) as Body;
    const maxUsd = typeof body.maxUsd === 'number' ? body.maxUsd : DEFAULT_MAX_USD;
    if (typeof body.userId !== 'string' || typeof body.text !== 'string' || !body.text.trim()) {
      return c.json({ error: { code: 'INVALID_INPUT' } }, 400);
    }
    const db = sql(env);
    const owner = await db
      .prepare("SELECT id FROM users WHERE id = ?1 AND role = 'admin' AND status = 'active'")
      .bind(body.userId)
      .first<{ id: string }>();
    if (!owner) return c.json({ error: { code: 'NOT_FOUND' } }, 404);

    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const token = btoa(String.fromCharCode(...bytes))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replace(/=+$/, '');
    const hash = await hmac(env.AUTH_SECRET, token);
    const now = Date.now();
    await db
      .prepare(
        'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?1, ?2, ?3, ?4)',
      )
      .bind(hash, owner.id, iso(now), iso(now + SESSION_MINUTES * 60_000))
      .run();

    let ctx: typeof c.executionCtx | undefined;
    try {
      ctx = c.executionCtx;
    } catch {
      // No execution context (tests).
    }
    const call = (path: string, payload: unknown) =>
      routes.request(
        path,
        {
          method: 'POST',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        },
        c.env,
        ctx,
      );
    try {
      const written = await call('/text', { text: body.text.trim() });
      const answer = (await written.json().catch(() => ({}))) as {
        project?: { id?: string };
      };
      const project = answer.project;
      if (written.status !== 201 || !project?.id) {
        return c.json({ step: 'scenario', status: written.status, answer }, 502);
      }
      const saved = await new ProjectService({ db }).get(owner.id, project.id);
      if (!saved?.scenario) return c.json({ step: 'scenario', projectId: project.id }, 502);
      const fast = PRICING.tiers.find((t) => t.id === 'fast')!;
      const usd = tierCostUsd(saved.scenario, fast, PRICING);
      if (usd > maxUsd) return c.json({ step: 'estimate', projectId: project.id, usd }, 422);

      const started = await call(`/${project.id}/generate`, { tier: 'fast', aspectRatio: '9:16' });
      const made = (await started.json().catch(() => ({}))) as Record<string, unknown>;
      return c.json({ projectId: project.id, usd, ...made }, started.status as 202);
    } finally {
      await db
        .prepare('UPDATE sessions SET revoked_at = ?2 WHERE token_hash = ?1')
        .bind(hash, iso(Date.now()))
        .run();
    }
  });

  /** Where a sample video stands, and its file once it is made. */
  sampleVideo.get('/:id', async (c) => {
    const g = await new GenerationService({
      db: sql(c.env),
      secret: (c.env as Env & { AUTH_SECRET?: string }).AUTH_SECRET ?? '',
    }).byId(c.req.param('id'));
    if (!g) return c.json({ error: { code: 'NOT_FOUND' } }, 404);
    return c.json({
      status: g.status,
      seconds: g.seconds,
      costUsd: g.costUsd,
      videoKey: g.videoKey ?? null,
      failure: g.failure ?? null,
    });
  });

  return sampleVideo;
}
