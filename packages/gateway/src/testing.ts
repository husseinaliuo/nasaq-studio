import type { SqlDatabase, SqlStatement } from './budget';

/**
 * Higgsfield's real answers to POST /estimate/<model-path>, copied exactly from the Staging
 * price check (run 49288059694, 14 December 2026). The answer was the same for 480p and 720p
 * requests, so it does not depend on the request. Tests use these so the price reader keeps
 * working on what Higgsfield actually sends. Test data only: nothing here runs in the app.
 */
export const HIGGSFIELD_ESTIMATE_ANSWERS = {
  'bytedance/seedance-2.5/image-to-video': {
    type: 'description',
    pricing_description:
      'Standard self-serve rates in USD per video second: 480p: $0.1177; 720p: $0.2647; 1080p: $0.6518, 4K: $1.1052. Total price = selected rate × output duration in seconds.',
  },
  'alibaba/wan-3.0/image-to-video': {
    type: 'description',
    pricing_description:
      'Standard self-serve rates in USD per video second: 480p: $0.0375; 720p: $0.0750; 1080p: $0.1500. Total price = selected rate × output duration in seconds.',
  },
  'kling-video/v3.0/std/image-to-video': {
    type: 'description',
    pricing_description:
      'Standard self-serve rates in USD per second of output video at 720p: audio off (sound=off): $0.0714; audio on (sound=on): $0.1071. Total price = selected rate × output duration in seconds. For explicit multi-shot requests, output duration is the sum of the shot durations. Applicable customer discounts are reflected in the pricing API.',
  },
} as const;

interface SyncStatement {
  run(...params: unknown[]): { changes: number | bigint };
  get(...params: unknown[]): unknown;
  all(...params: unknown[]): unknown[];
}
interface SyncDatabase {
  exec(sql: string): void;
  prepare(sql: string): SyncStatement;
}

/**
 * A D1-like database in memory, on Node's built-in SQLite, for tests only: the same SQL runs on
 * Cloudflare D1, which is SQLite too. The module is loaded when called, so nothing in the app
 * ever imports it.
 */
export async function sqliteDatabase(sql = ''): Promise<SqlDatabase> {
  const sqlite = (await import(/* @vite-ignore */ `node:${'sqlite'}`)) as {
    DatabaseSync: new (path: string) => SyncDatabase;
  };
  const db = new sqlite.DatabaseSync(':memory:');
  if (sql) db.exec(sql);
  const statement = (query: string, params: unknown[] = []): SqlStatement => ({
    bind: (...values: unknown[]) => statement(query, values),
    first: async <T>() => (db.prepare(query).get(...params) ?? null) as T | null,
    all: async <T>() => ({ results: db.prepare(query).all(...params) as T[] }),
    run: async () => ({ meta: { changes: Number(db.prepare(query).run(...params).changes) } }),
  });
  return { prepare: (query: string) => statement(query) };
}

/** The app's D1 migrations (apps/studio/migrations), in order, as one SQL text. */
export async function appMigrations(): Promise<string> {
  const fs = (await import(/* @vite-ignore */ `node:${'fs'}`)) as {
    readdirSync(path: URL): string[];
    readFileSync(path: URL, encoding: 'utf8'): string;
  };
  const here = (import.meta as unknown as { url: string }).url;
  const dir = new URL('../../../apps/studio/migrations/', here);
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => fs.readFileSync(new URL(name, dir), 'utf8'))
    .join('\n');
}
