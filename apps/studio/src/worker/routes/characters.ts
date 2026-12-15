import { readCharacterInput, type CharacterListResponse, type CharacterResponse } from '@nasaq/api';
import { Hono, type Context } from 'hono';
import { sql } from '../budget';
import { MemoryOtpSender } from '../auth/otp-sender';
import { AuthService } from '../auth/service';
import { CharacterLimitError, CharacterService } from '../characters/service';
import { sessionToken, type AuthSecrets } from './auth';

const fail = (code: string) => ({ error: { code } });

/**
 * /api/characters (task 1.9): the people the user saved to cast in their videos. Saving one
 * sends nothing anywhere; its description goes to the writer only with an idea.
 */
export function createCharacterRoutes(options: { now?: () => number } = {}) {
  const characters = new Hono<{ Bindings: Env }>();

  async function session(c: Context) {
    const env = c.env as Env & AuthSecrets;
    c.header('Cache-Control', 'no-store');
    if (!env.AUTH_SECRET) return { error: c.json(fail('NOT_CONFIGURED'), 503) } as const;
    const db = sql(env);
    const auth = new AuthService({ db, sender: new MemoryOtpSender(), secret: env.AUTH_SECRET });
    const user = await auth.userOf(sessionToken(c));
    if (!user) return { error: c.json(fail('SIGNED_OUT'), 401) } as const;
    return { user, service: new CharacterService({ db, now: options.now }) } as const;
  }

  const input = async (c: Context) => readCharacterInput(await c.req.json().catch(() => null));

  characters.get('/', async (c) => {
    const s = await session(c);
    if ('error' in s) return s.error;
    return c.json<CharacterListResponse>({ characters: await s.service.list(s.user.id) });
  });

  characters.post('/', async (c) => {
    const s = await session(c);
    if ('error' in s) return s.error;
    const body = await input(c);
    if (!body) return c.json(fail('INVALID_CHARACTER'), 400);
    try {
      return c.json<CharacterResponse>({ character: await s.service.create(s.user.id, body) }, 201);
    } catch (err) {
      if (err instanceof CharacterLimitError) return c.json(fail('TOO_MANY_CHARACTERS'), 409);
      throw err;
    }
  });

  characters.patch('/:id', async (c) => {
    const s = await session(c);
    if ('error' in s) return s.error;
    const body = await input(c);
    if (!body) return c.json(fail('INVALID_CHARACTER'), 400);
    const character = await s.service.update(s.user.id, c.req.param('id'), body);
    if (!character) return c.json(fail('CHARACTER_NOT_FOUND'), 404);
    return c.json<CharacterResponse>({ character });
  });

  characters.delete('/:id', async (c) => {
    const s = await session(c);
    if ('error' in s) return s.error;
    if (!(await s.service.remove(s.user.id, c.req.param('id')))) {
      return c.json(fail('CHARACTER_NOT_FOUND'), 404);
    }
    return c.json({ deleted: true });
  });

  return characters;
}
