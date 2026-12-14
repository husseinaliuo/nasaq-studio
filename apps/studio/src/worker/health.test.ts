import { describe, expect, it, vi } from 'vitest';
import type { HealthResponse } from '../shared/health';
import { app } from './app';

type FakeOptions = { dbFails?: boolean; noMigrationsTable?: boolean; r2Fails?: boolean };

function fakeEnv({ dbFails, noMigrationsTable, r2Fails }: FakeOptions = {}): Env {
  const db = {
    prepare(sql: string) {
      return {
        async first() {
          if (dbFails) throw new Error('D1 unavailable');
          if (sql.includes('d1_migrations')) {
            if (noMigrationsTable) throw new Error('no such table: d1_migrations');
            return { n: 1 };
          }
          return { one: 1 };
        },
      };
    },
  };
  const media = {
    async head() {
      if (r2Fails) throw new Error('R2 unavailable');
      return null;
    },
  };
  return { DB: db, MEDIA: media, APP_ENV: 'staging' } as unknown as Env;
}

async function getHealth(env: Env) {
  const res = await app.request('/api/health', {}, env);
  return { status: res.status, body: (await res.json()) as HealthResponse, res };
}

describe('GET /api/health', () => {
  it('reports both services up', async () => {
    const { status, body, res } = await getHealth(fakeEnv());
    expect(status).toBe(200);
    expect(body).toEqual({
      ok: true,
      env: 'staging',
      checks: { database: 'ok', storage: 'ok' },
      migrations: 1,
    });
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('still works before the first migration', async () => {
    const { status, body } = await getHealth(fakeEnv({ noMigrationsTable: true }));
    expect(status).toBe(200);
    expect(body.migrations).toBe(0);
  });

  it('returns 503 and names the broken service', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const db = await getHealth(fakeEnv({ dbFails: true }));
    expect(db.status).toBe(503);
    expect(db.body.checks).toEqual({ database: 'down', storage: 'ok' });

    const r2 = await getHealth(fakeEnv({ r2Fails: true }));
    expect(r2.status).toBe(503);
    expect(r2.body.checks).toEqual({ database: 'ok', storage: 'down' });
  });
});

describe('unknown API routes', () => {
  it('answer with a code the app can translate', async () => {
    const res = await app.request('/api/nope', {}, fakeEnv());
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: 'NOT_FOUND' } });
  });
});
