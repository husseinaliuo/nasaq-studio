import { Hono } from 'hono';
import { toAppEnv, type HealthResponse, type ServiceStatus } from '../../shared/health';

/** Any object key works: a missing object still proves the bucket answers. */
const STORAGE_PROBE_KEY = '__health__/probe';

async function checkDatabase(
  db: D1Database,
): Promise<{ status: ServiceStatus; migrations: number }> {
  try {
    await db.prepare('SELECT 1 AS one').first();
  } catch (err) {
    console.error('Health: D1 is down', err);
    return { status: 'down', migrations: 0 };
  }
  try {
    const row = await db.prepare('SELECT COUNT(*) AS n FROM d1_migrations').first<{ n: number }>();
    return { status: 'ok', migrations: row?.n ?? 0 };
  } catch {
    // The table only exists after the first migration has run.
    return { status: 'ok', migrations: 0 };
  }
}

async function checkStorage(bucket: R2Bucket): Promise<ServiceStatus> {
  try {
    await bucket.head(STORAGE_PROBE_KEY);
    return 'ok';
  } catch (err) {
    console.error('Health: R2 is down', err);
    return 'down';
  }
}

export const health = new Hono<{ Bindings: Env }>();

health.get('/', async (c) => {
  const [database, storage] = await Promise.all([
    checkDatabase(c.env.DB),
    checkStorage(c.env.MEDIA),
  ]);
  const ok = database.status === 'ok' && storage === 'ok';
  const body: HealthResponse = {
    ok,
    env: toAppEnv(c.env.APP_ENV),
    checks: { database: database.status, storage },
    migrations: database.migrations,
  };
  c.header('Cache-Control', 'no-store');
  return c.json(body, ok ? 200 : 503);
});
