import type { GenerationResponse } from '@nasaq/api';
import { Hono } from 'hono';
import { sql } from '../budget';
import { MemoryOtpSender } from '../auth/otp-sender';
import { AuthService } from '../auth/service';
import { GenerationService } from '../generations/service';
import { sessionToken, type AuthSecrets } from './auth';
import { shownGeneration } from './projects';

/* /api/generations (task 1.4): where one of the user's videos is, with a fresh link once done. */

export function createGenerationRoutes(options: { now?: () => number } = {}) {
  const generations = new Hono<{ Bindings: Env }>();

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

  return generations;
}
