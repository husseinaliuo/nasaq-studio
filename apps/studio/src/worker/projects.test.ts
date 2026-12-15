import {
  AI_CONSENT_VERSION,
  FUSHA_WORDS,
  voiceCue,
  PRICING,
  TEMPLATE_CAST_MAX,
  TEMPLATE_IDS,
  TEMPLATE_OWN_LINES,
  type InvalidLinesError,
  type ProjectListResponse,
  type ProjectResponse,
  type ProjectStreamEvent,
} from '@nasaq/api';
import type { SqlDatabase, TextRequest } from '@nasaq/gateway';
import { appMigrations, sqliteDatabase } from '@nasaq/gateway/testing';
import {
  DIALECTS,
  SCENARIO_MODEL_ID,
  TEMPLATES,
  readScenario,
  type TextClient,
} from '@nasaq/scenario';
import { SCENARIO_ANSWERS, TALKING_ANSWERS } from '@nasaq/scenario/testing';
import { Hono } from 'hono';
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryOtpSender } from './auth/otp-sender';
import { AuthService } from './auth/service';
import { estimateCredits, tierCostUsd } from './projects/estimate';
import type { InvalidOwnError } from '@nasaq/api';
import { WRITING_TIMEOUT_MS } from './projects/service';
import { createAuthRoutes } from './routes/auth';
import { createConsentRoutes } from './routes/consents';
import { createProjectRoutes } from './routes/projects';

// Mocks only: no call here reaches a paid model.

const SECRET = 'test-auth-secret-0123456789abcdef';
const PHONE = '9647701234567';
const GOOD = JSON.stringify(SCENARIO_ANSWERS.wataniya);
const IDEA = 'واحد ينتظر الوطنية بعز الصيف';
let db: SqlDatabase;
let now: number;

beforeEach(async () => {
  db = await sqliteDatabase(await appMigrations());
  now = Date.parse('2026-12-15T10:00:00Z');
});

/** A writer that streams each of its answers in small pieces, as Claude does. */
function fakeWriter(answers: Array<{ text: string; stopReason?: string }>) {
  const requests: TextRequest[] = [];
  const write: TextClient = async (request) => {
    requests.push(request);
    const next = answers.shift();
    if (!next) throw new Error('asked for more answers than the test gave');
    for (let i = 0; i < next.text.length; i += 40) request.onText?.(next.text.slice(i, i + 40));
    return {
      text: next.text,
      stopReason: next.stopReason ?? 'end_turn',
      usage: { input: 100, output: 1000, cacheWrite: 0, cacheRead: 3000 },
      modelId: SCENARIO_MODEL_ID,
      costUsd: 0.0105,
      attempts: 1,
    };
  };
  return { write, requests };
}

const sender = new MemoryOtpSender();
const env = (extra: Record<string, unknown> = {}) =>
  ({ DB: db, APP_ENV: 'staging', AUTH_SECRET: SECRET, ...extra }) as unknown as Env;

function app(writer: TextClient | null, structurer: TextClient | null = null) {
  return new Hono()
    .route(
      '/api/auth',
      createAuthRoutes(() => sender),
    )
    .route(
      '/api/projects',
      createProjectRoutes(() => writer, { now: () => now, structurerFor: () => structurer }),
    )
    .route('/api/consents', createConsentRoutes());
}

/** Signs in and, unless told not to, agrees to send their words to the AI providers. */
async function signIn(a: Hono, agree = true) {
  const json = { 'content-type': 'application/json', 'x-nasaq-client': 'native' };
  await a.request(
    'https://x/api/auth/code',
    { method: 'POST', headers: json, body: JSON.stringify({ phone: '07701234567' }) },
    env(),
  );
  const res = await a.request(
    'https://x/api/auth/verify',
    {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ phone: '07701234567', code: sender.sent.get(PHONE) }),
    },
    env(),
  );
  const token = ((await res.json()) as { token: string }).token;
  if (agree) await consent(a, token, 'POST', { version: AI_CONSENT_VERSION });
  return token;
}

const consent = (a: Hono, token: string, method: string, body?: unknown) =>
  a.request(
    `https://x/api/consents${method === 'GET' ? '' : '/ai'}`,
    {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
    env(),
  );

const call = (a: Hono, token: string, path: string, method = 'GET', body?: unknown) =>
  a.request(
    `https://x/api/projects${path}`,
    {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
    env(),
  );

async function events(res: Response): Promise<ProjectStreamEvent[]> {
  const text = await res.text();
  return text
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as ProjectStreamEvent);
}

/** The credit lines so far, oldest first. */
async function ledger() {
  const { results } = await db
    .prepare('SELECT reason, delta FROM credit_ledger ORDER BY seq')
    .all<{ reason: string; delta: number }>();
  return results;
}

async function balance() {
  const row = await db
    .prepare('SELECT balance_after FROM credit_ledger ORDER BY seq DESC LIMIT 1')
    .first<{ balance_after: number }>();
  return row?.balance_after ?? 0;
}

/**
 * Moves the signed-in user's balance to `credits` with one appended line (the ledger takes no
 * edits): a hold to lower it, or a settle line to raise it, standing in for a top-up.
 */
async function setBalance(credits: number) {
  const user = await db.prepare('SELECT id FROM users').first<{ id: string }>();
  const delta = credits - (await balance());
  await db
    .prepare(
      `INSERT INTO credit_ledger (id, user_id, delta, reason, ref_type, ref_id, balance_after, created_at)
       VALUES (?1, ?2, ?3, ?4, 'hold', ?5, ?6, ?7)`,
    )
    .bind(
      crypto.randomUUID(),
      user!.id,
      delta,
      delta < 0 ? 'hold' : 'settle',
      `test:${crypto.randomUUID()}`,
      credits,
      new Date(now).toISOString(),
    )
    .run();
}

describe('writing a scenario', () => {
  it('streams the lines as they are written, then the saved draft with its cost', async () => {
    const writer = fakeWriter([{ text: GOOD }]);
    const a = app(writer.write);
    const token = await signIn(a);
    const res = await call(a, token, '', 'POST', { idea: `  ${IDEA}  ` });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/x-ndjson');
    const all = await events(res);

    expect(all[0]).toMatchObject({ type: 'started' });
    const previews = all.filter((e) => e.type === 'preview');
    expect(previews.length).toBeGreaterThan(0);
    const done = all.at(-1)!;
    expect(done.type).toBe('done');
    if (done.type !== 'done') return;
    const p = done.project;
    expect(p).toMatchObject({
      status: 'draft',
      idea: IDEA,
      templateId: 'tahshish',
      title: 'انتظار الوطنية',
    });
    expect(p.shots.map((s) => s.kind)).toEqual(['talk', 'talk', 'silent', 'talk']);
    expect(p.shots[0]).toMatchObject({ speaker: 'a', maxWords: expect.any(Number) });
    // The English prompts stay on the server.
    expect(JSON.stringify(p)).not.toContain('visual');
    expect(p.estimate).toEqual({
      tiers: [
        { id: 'fast', credits: expect.any(Number) },
        { id: 'best', credits: expect.any(Number) },
      ],
      // The ready-made scenario cost $0.0105, × markup 2 = $0.021: one credit (the least).
      balance: PRICING.trialCredits - 1,
    });
    expect(writer.requests[0]!.experiment).toBe('scenario');
    expect(await ledger()).toEqual([
      { reason: 'trial', delta: PRICING.trialCredits },
      { reason: 'hold', delta: -PRICING.scenarioHoldCredits },
      { reason: 'settle', delta: PRICING.scenarioHoldCredits - 1 },
    ]);

    const row = await db
      .prepare('SELECT status, writer_cost_usd, writer_ms FROM projects')
      .first<{ status: string; writer_cost_usd: number; writer_ms: number }>();
    expect(row).toMatchObject({ status: 'draft', writer_cost_usd: 0.0105 });
    expect(row!.writer_ms).toBeGreaterThanOrEqual(0);

    const again = await call(a, token, `/${p.id}`);
    expect(((await again.json()) as ProjectResponse).project).toEqual(p);
  });

  it('starts the preview over when a broken answer is repaired', async () => {
    const broken = JSON.stringify({ ...SCENARIO_ANSWERS.wataniya, title: 'Waiting' });
    const writer = fakeWriter([{ text: broken }, { text: GOOD }]);
    const a = app(writer.write);
    const all = await events(await call(a, await signIn(a), '', 'POST', { idea: IDEA }));
    const answers = all.flatMap((e) => (e.type === 'preview' ? [e.answer] : []));
    expect(answers).toContain(1);
    expect(answers.at(-1)).toBe(2);
    expect(all.at(-1)).toMatchObject({ type: 'done' });
  });

  it('says why when the writer refuses, and keeps it as refused', async () => {
    const refusal = JSON.stringify({
      ...SCENARIO_ANSWERS.wataniya,
      decision: 'refuse',
      refusal_reason: 'real_person',
    });
    const a = app(fakeWriter([{ text: refusal }]).write);
    const all = await events(await call(a, await signIn(a), '', 'POST', { idea: IDEA }));
    expect(all.at(-1)).toMatchObject({
      type: 'error',
      code: 'SCENARIO_REFUSED',
      project: { status: 'refused', refusalReason: 'real_person', shots: [] },
    });
    // Nothing was written, so nothing is charged.
    expect((await ledger()).at(-1)).toEqual({
      reason: 'release',
      delta: PRICING.scenarioHoldCredits,
    });
    expect(await balance()).toBe(PRICING.trialCredits);
  });

  it('writes nothing without the credits for it, and charges nothing', async () => {
    const writer = fakeWriter([]);
    const a = app(writer.write);
    const token = await signIn(a);
    await setBalance(PRICING.scenarioHoldCredits - 1);
    const res = await call(a, token, '', 'POST', { idea: IDEA });
    expect(res.status).toBe(402);
    expect(await res.json()).toEqual({ error: { code: 'INSUFFICIENT_CREDITS' } });
    expect(writer.requests).toHaveLength(0);
    expect(await db.prepare('SELECT id FROM projects').first()).toBeNull();
  });

  it('charges the real cost × markup, up to the credits it held', async () => {
    const pricey = fakeWriter([{ text: GOOD }]);
    const write: TextClient = async (request) => ({ ...(await pricey.write(request)), costUsd: 1 });
    const a = app(write);
    await events(await call(a, await signIn(a), '', 'POST', { idea: IDEA }));
    expect(await balance()).toBe(PRICING.trialCredits - PRICING.scenarioHoldCredits);
  });

  it('fails cleanly when the writer breaks', async () => {
    const write: TextClient = async () => {
      throw new Error('network');
    };
    const a = app(write);
    const all = await events(await call(a, await signIn(a), '', 'POST', { idea: IDEA }));
    expect(all.at(-1)).toEqual({ type: 'error', code: 'SCENARIO_FAILED' });
    const row = await db.prepare('SELECT status FROM projects').first<{ status: string }>();
    expect(row!.status).toBe('failed');
    expect(await balance()).toBe(PRICING.trialCredits);
  });

  it('writes one person talking to the camera when asked for that template', async () => {
    const writer = fakeWriter([{ text: JSON.stringify(TALKING_ANSWERS.mawlida) }]);
    const a = app(writer.write);
    const token = await signIn(a);
    const res = await call(a, token, '', 'POST', {
      idea: 'وحدة تشتكي من صاحب المولدة',
      templateId: 'talking',
    });
    const done = (await events(res)).at(-1)!;
    expect(done.type).toBe('done');
    if (done.type !== 'done') return;
    expect(done.project).toMatchObject({ templateId: 'talking', status: 'draft' });
    expect(done.project.characters).toHaveLength(1);
    expect(writer.requests[0]!.system).toContain('exactly one invented person');

    const list = (await (await call(a, token, '')).json()) as ProjectListResponse;
    expect(list.projects[0]).toMatchObject({ id: done.project.id, templateId: 'talking' });
  });

  it('refuses a template it does not know, and more saved characters than it takes', async () => {
    const writer = fakeWriter([]);
    const a = app(writer.write);
    const token = await signIn(a);
    const unknown = await call(a, token, '', 'POST', { idea: IDEA, templateId: 'poster' });
    expect(unknown.status).toBe(400);
    expect(await unknown.json()).toEqual({ error: { code: 'INVALID_TEMPLATE' } });
    const two = await call(a, token, '', 'POST', {
      idea: IDEA,
      templateId: 'talking',
      castIds: ['c1', 'c2'],
    });
    expect(two.status).toBe(400);
    expect(await two.json()).toEqual({ error: { code: 'INVALID_CAST' } });
    expect(writer.requests).toHaveLength(0);
  });

  it('refuses an empty or long idea, and works only with the writer set up', async () => {
    const a = app(fakeWriter([]).write);
    const token = await signIn(a);
    for (const idea of ['   ', 'ب'.repeat(301), 5]) {
      const res = await call(a, token, '', 'POST', { idea });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: { code: 'INVALID_IDEA' } });
    }
    const off = app(null);
    const res = await call(off, await signIn(off), '', 'POST', { idea: IDEA });
    expect(res.status).toBe(503);
  });

  it('asks for a sign-in', async () => {
    const res = await app(fakeWriter([]).write).request(
      'https://x/api/projects',
      { method: 'POST', body: JSON.stringify({ idea: IDEA }) },
      env(),
    );
    expect(res.status).toBe(401);
  });

  it('allows a set number of scenarios a day', async () => {
    const answers = Array.from({ length: PRICING.scenarioDailyLimit }, () => ({ text: GOOD }));
    const a = app(fakeWriter(answers).write);
    const token = await signIn(a);
    await setBalance(100);
    for (let i = 0; i < PRICING.scenarioDailyLimit; i += 1) {
      await events(await call(a, token, '', 'POST', { idea: IDEA }));
    }
    const res = await call(a, token, '', 'POST', { idea: IDEA });
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: { code: 'TOO_MANY_SCENARIOS' } });
    now += 24 * 60 * 60 * 1000 + 1;
    const next = app(fakeWriter([{ text: GOOD }]).write);
    expect((await call(next, token, '', 'POST', { idea: IDEA })).status).toBe(200);
  });
});

describe('a saved project', () => {
  async function draft() {
    const a = app(fakeWriter([{ text: GOOD }]).write);
    const token = await signIn(a);
    const all = await events(await call(a, token, '', 'POST', { idea: IDEA }));
    const done = all.at(-1)!;
    if (done.type !== 'done') throw new Error('no draft');
    return { a, token, project: done.project };
  }

  it('is only its owner’s', async () => {
    const { a, project } = await draft();
    // A second number signs in.
    await a.request(
      'https://x/api/auth/code',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-nasaq-client': 'native' },
        body: JSON.stringify({ phone: '07801234567' }),
      },
      env(),
    );
    const res = await a.request(
      'https://x/api/auth/verify',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-nasaq-client': 'native' },
        body: JSON.stringify({ phone: '07801234567', code: sender.sent.get('9647801234567') }),
      },
      env(),
    );
    const token = ((await res.json()) as { token: string }).token;
    expect((await call(a, token, `/${project.id}`)).status).toBe(404);
    expect(
      (await call(a, token, `/${project.id}/lines`, 'PATCH', { lines: [{ n: 1, line: 'هلا' }] }))
        .status,
    ).toBe(404);
  });

  it('takes edited lines and keeps them', async () => {
    const { a, token, project } = await draft();
    const res = await call(a, token, `/${project.id}/lines`, 'PATCH', {
      lines: [{ n: 2, line: 'شغّلت المبردة كلها!' }],
    });
    expect(res.status).toBe(200);
    const edited = ((await res.json()) as ProjectResponse).project;
    expect(edited.shots[1]!.line).toBe('شغّلت المبردة كلها!');
    expect(edited.estimate).toEqual(project.estimate);
    const again = ((await (await call(a, token, `/${project.id}`)).json()) as ProjectResponse)
      .project;
    expect(again.shots[1]!.line).toBe('شغّلت المبردة كلها!');
  });

  it('says which line breaks which rule, and saves none of them', async () => {
    const { a, token, project } = await draft();
    const res = await call(a, token, `/${project.id}/lines`, 'PATCH', {
      lines: [
        { n: 1, line: 'هلا بيك' },
        { n: 2, line: 'حمودي الوطنية راح تجي هسه وكلشي لازم يشتغل سوة بسرعة يابه گوم' },
      ],
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as InvalidLinesError;
    expect(body.error.code).toBe('INVALID_LINES');
    expect(body.error.problems).toEqual([
      expect.objectContaining({ n: 2, code: 'TOO_LONG', seconds: 4 }),
    ]);
    const again = ((await (await call(a, token, `/${project.id}`)).json()) as ProjectResponse)
      .project;
    expect(again.shots[0]!.line).toBe(project.shots[0]!.line);
  });

  it('refuses a malformed edit', async () => {
    const { a, token, project } = await draft();
    for (const body of [{}, { lines: [] }, { lines: [{ n: '1', line: 'هلا' }] }]) {
      expect((await call(a, token, `/${project.id}/lines`, 'PATCH', body)).status).toBe(400);
    }
  });

  it('shows a scenario stuck in writing as failed, and never as editable', async () => {
    const a = app(fakeWriter([]).write);
    const token = await signIn(a);
    const user = await db.prepare('SELECT id FROM users').first<{ id: string }>();
    await db
      .prepare(
        `INSERT INTO projects (id, user_id, idea, template_id, dialect_id, status, created_at, updated_at)
         VALUES ('p1', ?1, ?2, 'tahshish', 'ar-IQ-baghdad', 'writing', ?3, ?3)`,
      )
      .bind(user!.id, IDEA, new Date(now - WRITING_TIMEOUT_MS - 1).toISOString())
      .run();
    const res = await call(a, token, '/p1');
    expect(((await res.json()) as ProjectResponse).project.status).toBe('failed');
    const edit = await call(a, token, '/p1/lines', 'PATCH', { lines: [{ n: 1, line: 'هلا' }] });
    expect(edit.status).toBe(409);
  });

  it('goes with the account', async () => {
    const { project } = await draft();
    const auth = new AuthService({ db, sender, secret: SECRET });
    const user = await db.prepare('SELECT * FROM users').first<{ id: string; phone: string }>();
    await auth.deleteAccount({ ...user!, name: null, role: 'user', status: 'active' });
    const left = await db.prepare('SELECT COUNT(*) AS n FROM projects').first<{ n: number }>();
    expect(left!.n).toBe(0);
    expect(project.id).toBeTruthy();
  });
});

describe('the library', () => {
  it('lists the owner’s projects newest first, with titles and no lines', async () => {
    const a = app(fakeWriter([{ text: GOOD }]).write);
    const token = await signIn(a);
    const user = await db.prepare('SELECT id FROM users').first<{ id: string }>();
    // An older scenario cut off while writing: it lists as failed.
    await db
      .prepare(
        `INSERT INTO projects (id, user_id, idea, template_id, dialect_id, status, created_at, updated_at)
         VALUES ('old', ?1, 'فكرة قديمة', 'tahshish', 'ar-IQ-baghdad', 'writing', ?2, ?2)`,
      )
      .bind(user!.id, new Date(now - WRITING_TIMEOUT_MS - 1).toISOString())
      .run();
    const done = (await events(await call(a, token, '', 'POST', { idea: IDEA }))).at(-1)!;
    if (done.type !== 'done') throw new Error('no draft');

    const res = await call(a, token, '');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const { projects } = (await res.json()) as ProjectListResponse;
    expect(projects.map((p) => [p.id, p.status])).toEqual([
      [done.project.id, 'draft'],
      ['old', 'failed'],
    ]);
    expect(projects[0]).toEqual({
      id: done.project.id,
      idea: IDEA,
      templateId: 'tahshish',
      status: 'draft',
      title: done.project.title,
      totalSeconds: done.project.totalSeconds,
      createdAt: done.project.createdAt,
    });
    expect(JSON.stringify(projects)).not.toContain('prompt');
  });

  it('shows nobody else’s projects, and asks for a sign-in', async () => {
    const a = app(fakeWriter([]).write);
    const token = await signIn(a);
    const at = new Date(now).toISOString();
    await db
      .prepare(
        `INSERT INTO users (id, phone, created_at, updated_at) VALUES ('u2', '9647801234567', ?1, ?1)`,
      )
      .bind(at)
      .run();
    await db
      .prepare(
        `INSERT INTO projects (id, user_id, idea, template_id, dialect_id, status, created_at, updated_at)
         VALUES ('theirs', 'u2', 'فكرة غيرك', 'tahshish', 'ar-IQ-baghdad', 'failed', ?1, ?1)`,
      )
      .bind(at)
      .run();
    const { projects } = (await (await call(a, token, '')).json()) as ProjectListResponse;
    expect(projects).toEqual([]);
    expect((await call(a, 'nope', '')).status).toBe(401);
  });
});

describe('the cost estimate', () => {
  const reading = readScenario(SCENARIO_ANSWERS.wataniya, TEMPLATES.tahshish);
  if (reading.kind !== 'scenario') throw new Error('the fixture must be valid');
  const scenario = reading.scenario;

  it('prices what the generation asks for: one first frame and one video of the scene', () => {
    // 1 frame at 0.004, and the scene's 15 seconds at the tier's rate, from the model list.
    const fast = PRICING.tiers.find((t) => t.id === 'fast')!;
    const best = PRICING.tiers.find((t) => t.id === 'best')!;
    expect(tierCostUsd(scenario, fast)).toBeCloseTo(0.004 + 15 * 0.049, 6);
    expect(tierCostUsd(scenario, best)).toBeCloseTo(0.004 + 15 * 0.075, 6);
  });

  it('turns dollars into credits with the markup, rounding up', () => {
    expect(estimateCredits(scenario)).toEqual([
      { id: 'fast', credits: 15 },
      { id: 'best', credits: 23 },
    ]);
    const exact = { ...PRICING, markup: 1, creditUsd: tierCostUsd(scenario, PRICING.tiers[0]!) };
    expect(estimateCredits(scenario, exact)[0]!.credits).toBe(1);
  });
});

describe('consent to the AI providers', () => {
  it('sends no idea to the writer before the user agrees, and again after they take it back', async () => {
    const writer = fakeWriter([{ text: GOOD }]);
    const a = app(writer.write);
    const token = await signIn(a, false);
    const read = async (res: Response) =>
      ((await res.json()) as { aiProcessing: { granted: boolean; version: number } }).aiProcessing;

    expect(await read(await consent(a, token, 'GET'))).toEqual({
      granted: false,
      version: AI_CONSENT_VERSION,
    });
    const refused = await call(a, token, '', 'POST', { idea: IDEA });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: { code: 'CONSENT_REQUIRED' } });
    expect(writer.requests).toHaveLength(0);

    // An app showing an older text is sent back to show the new one.
    expect((await consent(a, token, 'POST', { version: AI_CONSENT_VERSION - 1 })).status).toBe(409);
    expect(
      (await read(await consent(a, token, 'POST', { version: AI_CONSENT_VERSION }))).granted,
    ).toBe(true);
    const written = await events(await call(a, token, '', 'POST', { idea: IDEA }));
    expect(written.at(-1)!.type).toBe('done');

    expect((await read(await consent(a, token, 'DELETE'))).granted).toBe(false);
    expect((await call(a, token, '', 'POST', { idea: IDEA })).status).toBe(403);
    expect(writer.requests).toHaveLength(1);
  });

  it('keeps the record of what was agreed and when it was taken back', async () => {
    const a = app(fakeWriter([]).write);
    const token = await signIn(a);
    await consent(a, token, 'DELETE');
    await consent(a, token, 'POST', { version: AI_CONSENT_VERSION });
    const rows = (
      await db
        .prepare('SELECT version, revoked_at FROM consents ORDER BY created_at, rowid')
        .all<{ version: number; revoked_at: string | null }>()
    ).results;
    expect(rows).toHaveLength(2);
    expect(rows[0]!.revoked_at).not.toBeNull();
    expect(rows[1]).toEqual({ version: AI_CONSENT_VERSION, revoked_at: null });
  });
});

describe('a scenario the user writes', () => {
  it('every fusha tip in the app comes from the Baghdadi dialect profile', () => {
    const profile = DIALECTS['ar-IQ-baghdad'].words;
    for (const w of FUSHA_WORDS) expect(profile).toContainEqual(w);
  });

  it('the app knows the same limits as each template', () => {
    for (const id of TEMPLATE_IDS) {
      const template = TEMPLATES[id];
      expect(TEMPLATE_CAST_MAX[id]).toBe(template.characters.max);
      expect(TEMPLATE_OWN_LINES[id]).toEqual({
        min: template.minTalkShots,
        max: template.shots.max,
      });
    }
  });

  const lines = [
    { speaker: 'a', line: 'تدرون شسوه صاحب المولدة اليوم؟' },
    { speaker: 'a', line: 'گطعها بنص الطبخة وگال هاي صيانة!' },
    { speaker: 'a', line: 'صيانة لجيبه مو للمولدة.' },
  ];
  const input = {
    templateId: 'talking',
    place: 'مطبخ ببغداد بالصيف',
    characters: [{ name: 'أم علي', description: 'امرأة بالأربعينات' }],
    lines,
  };
  const answer = (look = 'photorealistic, an Iraqi woman in her forties, black abaya') => ({
    decision: 'write',
    refusal_reason: 'none',
    title: 'صاحب المولدة',
    logline: 'أم علي تشتكي من صاحب المولدة.',
    setting: 'A Baghdad kitchen on a summer evening',
    characters: [{ id: 'a', look, voice: 'a warm, fed-up voice' }],
    shots: [1, 2, 3].map((n) => ({
      n,
      cast: ['a'],
      visual: 'Um Ali talks to the phone camera in her kitchen',
      camera: 'static',
      delivery: 'fed up',
    })),
  });

  /** The small model: answers from a list, each answer costing 0.05 USD. */
  function fakeStructurer(answers: Array<{ text: string; stopReason?: string }>) {
    const requests: TextRequest[] = [];
    const write: TextClient = async (request) => {
      requests.push(request);
      const next = answers.shift();
      if (!next) throw new Error('asked for more answers than the test gave');
      return {
        text: next.text,
        stopReason: next.stopReason ?? 'end_turn',
        usage: { input: 600, output: 1500, cacheWrite: 0, cacheRead: 2000 },
        modelId: 'anthropic-haiku-5.5',
        costUsd: 0.05,
        attempts: 1,
      };
    };
    return { write, requests };
  }

  it('makes a free draft with the lines word for word, its cost added to the video', async () => {
    const model = fakeStructurer([{ text: JSON.stringify(answer()) }]);
    const a = app(null, model.write);
    const token = await signIn(a);
    const before = await ledger();

    const res = await call(a, token, '/own', 'POST', input);
    expect(res.status).toBe(201);
    const project = ((await res.json()) as ProjectResponse).project;
    expect(project).toMatchObject({
      status: 'draft',
      source: 'own',
      templateId: 'talking',
      idea: 'مطبخ ببغداد بالصيف',
      title: 'صاحب المولدة',
      characters: [{ id: 'a', name: 'أم علي' }],
    });
    expect(project.shots.map((shot) => shot.line)).toEqual(lines.map((l) => l.line));
    expect(model.requests[0]).toMatchObject({ effort: 'low', experiment: 'own-scenario' });
    // Nothing charged for the draft.
    expect(await ledger()).toEqual(before);

    // 0.05 USD × markup 2 = one more credit on every tier.
    const row = await db
      .prepare('SELECT scenario_json, writer_cost_usd FROM projects WHERE id = ?1')
      .bind(project.id)
      .first<{ scenario_json: string; writer_cost_usd: number }>();
    expect(row!.writer_cost_usd).toBe(0.05);
    const plain = estimateCredits(JSON.parse(row!.scenario_json));
    expect(project.estimate!.tiers).toEqual(plain.map((t) => ({ ...t, credits: t.credits + 1 })));
    // It can be edited like any draft.
    const edited = await call(a, token, `/${project.id}/lines`, 'PATCH', {
      lines: [{ n: 3, line: 'صيانة لجيبه.' }],
    });
    expect(edited.status).toBe(200);
  });

  it('uses the voice the user picked for a new character, word for word', async () => {
    const model = fakeStructurer([{ text: JSON.stringify(answer()) }]);
    const a = app(null, model.write);
    const token = await signIn(a);
    const voiced = {
      ...input,
      characters: [{ name: 'أم علي', description: 'امرأة بالأربعينات', voiceId: 'woman-sharp' }],
    };
    const bad = await call(a, token, '/own', 'POST', {
      ...voiced,
      characters: [{ name: 'أم علي', voiceId: 'robot' }],
    });
    expect(bad.status).toBe(400);
    expect(model.requests).toHaveLength(0);

    const res = await call(a, token, '/own', 'POST', voiced);
    expect(res.status).toBe(201);
    const cue = voiceCue('woman-sharp');
    expect(model.requests[0]!.prompt).toContain(`<voice>${cue}</voice>`);
    const { id } = ((await res.json()) as ProjectResponse).project;
    const row = await db
      .prepare('SELECT scenario_json FROM projects WHERE id = ?1')
      .bind(id)
      .first<{ scenario_json: string }>();
    const saved = JSON.parse(row!.scenario_json) as { characters: { voice: string }[] };
    // The model wrote another voice; the one picked wins.
    expect(saved.characters[0]!.voice).toBe(cue);
  });

  it('needs no place: the writer picks one that fits, and the first line names the project', async () => {
    const model = fakeStructurer([{ text: JSON.stringify(answer()) }]);
    const a = app(null, model.write);
    const token = await signIn(a);
    const res = await call(a, token, '/own', 'POST', { ...input, place: '' });
    expect(res.status).toBe(201);
    const project = ((await res.json()) as ProjectResponse).project;
    expect(project.idea).toBe(lines[0]!.line);
    expect(JSON.stringify(model.requests[0])).toContain('an ordinary Iraqi place');
  });

  it('takes as many people as the customer writes, each with their own look and voice', async () => {
    const people = ['a', 'b', 'c'] as const;
    const crowd = {
      decision: 'write',
      refusal_reason: 'none',
      title: 'المولدة',
      logline: 'العائلة تتعارك على المولدة.',
      setting: 'A Baghdad living room on a summer evening',
      characters: people.map((id, i) => ({
        id,
        look: `photorealistic, an Iraqi person number ${i + 1}, in house clothes`,
        voice: `a voice number ${i + 1}`,
      })),
      shots: people.map((_, i) => ({
        n: i + 1,
        cast: [...people],
        visual: 'The family argues in the living room',
        camera: 'static',
        delivery: 'loud',
      })),
    };
    const model = fakeStructurer([{ text: JSON.stringify(crowd) }]);
    const a = app(null, model.write);
    const token = await signIn(a);
    const res = await call(a, token, '/own', 'POST', {
      templateId: 'tahshish',
      place: '',
      characters: [{ name: 'أبو علي' }, { name: 'أم علي' }, { name: 'زينب' }],
      lines: [
        { speaker: 'a', line: 'منو شغّل المبردة؟' },
        { speaker: 'b', line: 'مو آني، اسأل بنتك.' },
        { speaker: 'c', line: 'آني بس شحنت الموبايل!' },
      ],
    });
    expect(res.status).toBe(201);
    const project = ((await res.json()) as ProjectResponse).project;
    expect(project.characters.map((c) => c.name)).toEqual(['أبو علي', 'أم علي', 'زينب']);
  });

  it('lists what to fix, free, without asking the model or keeping a project', async () => {
    const model = fakeStructurer([]);
    const a = app(null, model.write);
    const token = await signIn(a);
    const res = await call(a, token, '/own', 'POST', {
      ...input,
      place: '',
      lines: [lines[0], { speaker: 'b', line: 'hello' }],
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as InvalidOwnError;
    expect(body.error.code).toBe('INVALID_OWN');
    expect(body.error.problems.map((p) => p.code)).toEqual(['UNKNOWN_SPEAKER', 'LINE_NOT_ARABIC']);
    expect(model.requests).toHaveLength(0);
    const count = await db.prepare('SELECT COUNT(*) AS n FROM projects').first<{ n: number }>();
    expect(count!.n).toBe(0);
  });

  it('casts a saved character and keeps the look drawn the first time', async () => {
    const model = fakeStructurer([{ text: JSON.stringify(answer()) }]);
    const a = app(null, model.write);
    const token = await signIn(a);
    const user = await db.prepare('SELECT id FROM users').first<{ id: string }>();
    const at = new Date(now).toISOString();
    await db
      .prepare(
        `INSERT INTO characters (id, user_id, name, description, style, created_at, updated_at)
         VALUES ('ch1', ?1, 'أم علي', 'امرأة بالأربعينات', 'realistic', ?2, ?2)`,
      )
      .bind(user!.id, at)
      .run();
    const res = await call(a, token, '/own', 'POST', {
      ...input,
      characters: [{ castId: 'ch1' }],
    });
    expect(res.status).toBe(201);
    const saved = await db
      .prepare('SELECT look_en FROM characters WHERE id = ?1')
      .bind('ch1')
      .first<{ look_en: string }>();
    expect(saved!.look_en).toBe('photorealistic, an Iraqi woman in her forties, black abaya');
    expect(model.requests[0]!.prompt).toContain('name="أم علي"');

    const unknown = await call(a, token, '/own', 'POST', {
      ...input,
      characters: [{ castId: 'nope' }],
    });
    expect(unknown.status).toBe(400);
  });

  it('says when the model refuses, and keeps it as refused', async () => {
    const refused = {
      ...answer(),
      decision: 'refuse',
      refusal_reason: 'real_person',
      title: '',
      logline: '',
      setting: '',
      characters: [],
      shots: [],
    };
    const a = app(null, fakeStructurer([{ text: JSON.stringify(refused) }]).write);
    const token = await signIn(a);
    const res = await call(a, token, '/own', 'POST', input);
    expect(res.status).toBe(422);
    const body = (await res.json()) as { error: { code: string; project: { status: string } } };
    expect(body.error).toMatchObject({
      code: 'SCENARIO_REFUSED',
      project: { status: 'refused', refusalReason: 'real_person' },
    });
  });

  it('refuses a malformed body, and sends nothing before the user agrees', async () => {
    const model = fakeStructurer([]);
    const a = app(null, model.write);
    const token = await signIn(a, false);
    expect((await call(a, token, '/own', 'POST', { place: 'x' })).status).toBe(400);
    expect(
      (await call(a, token, '/own', 'POST', { ...input, lines: [{ speaker: 'c', line: 'هلا' }] }))
        .status,
    ).toBe(400);
    expect((await call(a, token, '/own', 'POST', input)).status).toBe(403);
    expect(model.requests).toHaveLength(0);
  });

  it('works only with the small model set up', async () => {
    const a = app(null, null);
    const token = await signIn(a);
    expect((await call(a, token, '/own', 'POST', input)).status).toBe(503);
  });
});
