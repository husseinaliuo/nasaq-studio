import {
  AI_CONSENT_VERSION,
  CHARACTERS_MAX,
  voiceCue,
  type CharacterListResponse,
  type CharacterResponse,
  type ProjectStreamEvent,
} from '@nasaq/api';
import type { SqlDatabase, TextRequest } from '@nasaq/gateway';
import { appMigrations, sqliteDatabase } from '@nasaq/gateway/testing';
import { SCENARIO_MODEL_ID, type TextClient } from '@nasaq/scenario';
import { SCENARIO_ANSWERS } from '@nasaq/scenario/testing';
import { Hono } from 'hono';
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryOtpSender } from './auth/otp-sender';
import { createAuthRoutes } from './routes/auth';
import { createCharacterRoutes } from './routes/characters';
import { createConsentRoutes } from './routes/consents';
import { createProjectRoutes } from './routes/projects';

// Mocks only: no call here reaches a paid model.

const SECRET = 'test-auth-secret-0123456789abcdef';
const IDEA = 'واحد ينتظر الوطنية بعز الصيف';
const ABU_HASSAN = {
  name: 'أبو حسن',
  description: 'رجال بالخمسين، چبير، شوارب بيض، دشداشة بيضة',
  style: 'realistic',
};
const LOOK = SCENARIO_ANSWERS.wataniya.characters.find((c) => c.id === 'a')!.look;
let db: SqlDatabase;
let now: number;
const sender = new MemoryOtpSender();

beforeEach(async () => {
  db = await sqliteDatabase(await appMigrations());
  now = Date.parse('2026-12-15T10:00:00Z');
});

const env = () => ({ DB: db, APP_ENV: 'staging', AUTH_SECRET: SECRET }) as unknown as Env;

function fakeWriter(answers: string[]) {
  const requests: TextRequest[] = [];
  const write: TextClient = async (request) => {
    requests.push(request);
    const text = answers.shift();
    if (text === undefined) throw new Error('asked for more answers than the test gave');
    return {
      text,
      stopReason: 'end_turn',
      usage: { input: 100, output: 1000, cacheWrite: 0, cacheRead: 3000 },
      modelId: SCENARIO_MODEL_ID,
      costUsd: 0.01,
      attempts: 1,
    };
  };
  return { write, requests };
}

function app(writer: TextClient | null = null) {
  return new Hono()
    .route(
      '/api/auth',
      createAuthRoutes(() => sender),
    )
    .route('/api/characters', createCharacterRoutes({ now: () => now }))
    .route(
      '/api/projects',
      createProjectRoutes(() => writer, { now: () => now }),
    )
    .route('/api/consents', createConsentRoutes());
}

const request = (a: Hono, token: string | null, path: string, method = 'GET', body?: unknown) =>
  a.request(
    `https://x/api${path}`,
    {
      method,
      headers: {
        'content-type': 'application/json',
        'x-nasaq-client': 'native',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
    env(),
  );

async function signIn(a: Hono, local = '07701234567') {
  const phone = `964${local.slice(1)}`;
  await request(a, null, '/auth/code', 'POST', { phone: local });
  const res = await request(a, null, '/auth/verify', 'POST', {
    phone: local,
    code: sender.sent.get(phone),
  });
  const token = ((await res.json()) as { token: string }).token;
  await request(a, token, '/consents/ai', 'POST', { version: AI_CONSENT_VERSION });
  return token;
}

async function create(a: Hono, token: string, body: unknown = ABU_HASSAN) {
  const res = await request(a, token, '/characters', 'POST', body);
  return { status: res.status, body: (await res.json()) as CharacterResponse };
}

async function write(a: Hono, token: string, body: unknown) {
  const res = await request(a, token, '/projects', 'POST', body);
  if (!res.headers.get('content-type')?.includes('ndjson'))
    return { status: res.status, events: [] };
  const events = (await res.text())
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as ProjectStreamEvent);
  return { status: res.status, events };
}

describe('saved characters', () => {
  it('saves, lists, changes and deletes characters, only for their owner', async () => {
    const a = app();
    const token = await signIn(a);
    const made = await create(a, token, { ...ABU_HASSAN, name: '  أبو   "حسن"  ' });
    expect(made.status).toBe(201);
    expect(made.body.character).toMatchObject({
      name: 'أبو حسن',
      description: ABU_HASSAN.description,
      style: 'realistic',
      hasLook: false,
    });
    const id = made.body.character.id;

    const list = (await (await request(a, token, '/characters')).json()) as CharacterListResponse;
    expect(list.characters.map((c) => c.name)).toEqual(['أبو حسن']);

    const other = await signIn(a, '07801234567');
    expect(
      ((await (await request(a, other, '/characters')).json()) as CharacterListResponse).characters,
    ).toEqual([]);
    expect((await request(a, other, `/characters/${id}`, 'PATCH', ABU_HASSAN)).status).toBe(404);
    expect((await request(a, other, `/characters/${id}`, 'DELETE')).status).toBe(404);

    const changed = await request(a, token, `/characters/${id}`, 'PATCH', {
      ...ABU_HASSAN,
      style: 'cartoon',
    });
    expect(changed.status).toBe(200);
    expect(((await changed.json()) as CharacterResponse).character.style).toBe('cartoon');

    expect((await request(a, token, `/characters/${id}`, 'DELETE')).status).toBe(200);
    expect(
      ((await (await request(a, token, '/characters')).json()) as CharacterListResponse).characters,
    ).toEqual([]);
  });

  it('refuses a bad character, more than the limit, and a signed-out caller', async () => {
    const a = app();
    const token = await signIn(a);
    for (const bad of [
      { ...ABU_HASSAN, name: '   ' },
      { ...ABU_HASSAN, name: 'ا'.repeat(31) },
      { ...ABU_HASSAN, description: 'و'.repeat(201) },
      { ...ABU_HASSAN, style: 'oil-painting' },
      null,
    ]) {
      const res = await request(a, token, '/characters', 'POST', bad);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: { code: 'INVALID_CHARACTER' } });
    }
    for (let i = 0; i < CHARACTERS_MAX; i += 1) {
      expect((await create(a, token, { ...ABU_HASSAN, name: `شخصية ${i}` })).status).toBe(201);
    }
    const over = await request(a, token, '/characters', 'POST', ABU_HASSAN);
    expect(over.status).toBe(409);
    expect(await over.json()).toEqual({ error: { code: 'TOO_MANY_CHARACTERS' } });
    expect((await request(a, null, '/characters')).status).toBe(401);
  });

  it('casts a saved character, then keeps the look it was drawn with', async () => {
    const writer = fakeWriter([JSON.stringify(SCENARIO_ANSWERS.wataniya)]);
    const a = app(writer.write);
    const token = await signIn(a);
    const { id } = (await create(a, token)).body.character;

    const { status, events } = await write(a, token, { idea: IDEA, castIds: [id] });
    expect(status).toBe(200);
    expect(events.at(-1)).toMatchObject({ type: 'done' });
    expect(writer.requests[0]!.prompt).toContain(
      '<character id="a" name="أبو حسن" style="photorealistic">',
    );
    const row = await db
      .prepare('SELECT look_en FROM characters WHERE id = ?1')
      .bind(id)
      .first<{ look_en: string }>();
    expect(row?.look_en).toBe(LOOK);
    const list = (await (await request(a, token, '/characters')).json()) as CharacterListResponse;
    expect(list.characters[0]).toMatchObject({ hasLook: true });
    // The English look stays on the server.
    expect(JSON.stringify(list)).not.toContain(LOOK);

    // The next video sends the saved look; a new description forgets it.
    const next = fakeWriter([JSON.stringify(SCENARIO_ANSWERS.wataniya)]);
    const b = app(next.write);
    now += 60_000;
    await write(b, token, { idea: IDEA, castIds: [id] });
    expect(next.requests[0]!.prompt).toContain(`<saved_look>${LOOK}</saved_look>`);
    await request(a, token, `/characters/${id}`, 'PATCH', { ...ABU_HASSAN, description: 'شاب' });
    const after = await db
      .prepare('SELECT look_en FROM characters WHERE id = ?1')
      .bind(id)
      .first<{ look_en: string | null }>();
    expect(after?.look_en).toBeNull();
  });

  it('keeps the voice picked for a character, and the video uses it word for word', async () => {
    const writer = fakeWriter([JSON.stringify(SCENARIO_ANSWERS.wataniya)]);
    const a = app(writer.write);
    const token = await signIn(a);
    expect((await create(a, token, { ...ABU_HASSAN, voiceId: 'robot' })).status).toBe(400);
    const made = await create(a, token, { ...ABU_HASSAN, voiceId: 'old-man' });
    expect(made.body.character).toMatchObject({ voiceId: 'old-man' });
    const { id } = made.body.character;

    await write(a, token, { idea: IDEA, castIds: [id] });
    const cue = voiceCue('old-man');
    expect(writer.requests[0]!.prompt).toContain(`<voice>${cue}</voice>`);
    const row = await db
      .prepare(
        'SELECT scenario_json FROM projects WHERE user_id = (SELECT user_id FROM characters WHERE id = ?1)',
      )
      .bind(id)
      .first<{ scenario_json: string }>();
    const saved = JSON.parse(row!.scenario_json) as { characters: { id: string; voice: string }[] };
    expect(saved.characters.find((c) => c.id === 'a')?.voice).toBe(cue);
    expect(row!.scenario_json).toContain(cue);

    // Taking the voice off leaves the choice to the writer again.
    const off = await request(a, token, `/characters/${id}`, 'PATCH', ABU_HASSAN);
    expect(((await off.json()) as CharacterResponse).character.voiceId).toBeUndefined();
  });

  it("refuses a cast of someone else's, a repeated or a third character", async () => {
    const writer = fakeWriter([]);
    const a = app(writer.write);
    const token = await signIn(a);
    const other = await signIn(a, '07801234567');
    const mine = [
      (await create(a, token)).body.character.id,
      (await create(a, token, { ...ABU_HASSAN, name: 'حمودي' })).body.character.id,
      (await create(a, token, { ...ABU_HASSAN, name: 'أم علي' })).body.character.id,
    ];
    const theirs = (await create(a, other)).body.character.id;
    for (const castIds of [[theirs], [mine[0], mine[0]], mine, 'abc', [1]]) {
      const res = await request(a, token, '/projects', 'POST', { idea: IDEA, castIds });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: { code: 'INVALID_CAST' } });
    }
    expect(writer.requests).toHaveLength(0);
  });

  it('deletes them with the account', async () => {
    const a = app();
    const token = await signIn(a);
    await create(a, token);
    expect((await request(a, token, '/auth/account', 'DELETE')).status).toBe(200);
    const left = await db.prepare('SELECT COUNT(*) AS n FROM characters').first<{ n: number }>();
    expect(left?.n).toBe(0);
  });
});
