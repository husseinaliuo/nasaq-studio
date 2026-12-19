import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

/*
 * The secrets the deploy checks (the owner's security review, 19 Dec 2026): the list names every
 * secret the server reads, and the check stops a production deploy that lacks one.
 */

/** apps/studio/ */
const root = new URL('../', import.meta.url);
const list = JSON.parse(readFileSync(new URL('required-secrets.json', root), 'utf8')) as {
  production: string[];
  stagingOnly: string[];
  optional: Record<string, string>;
};

/** Every `interface …Secrets { NAME?: string }` in the server's code. */
function secretsInCode(): Set<string> {
  const names = new Set<string>();
  const walk = (dir: URL) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(new URL(`${entry.name}/`, dir));
      else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
        const source = readFileSync(new URL(entry.name, dir), 'utf8');
        for (const [, body] of source.matchAll(/interface \w*Secrets\b[^{]*\{([^}]*)\}/g)) {
          for (const [, name] of body!.matchAll(/^\s*([A-Z][A-Z0-9_]+)\?:\s*string;/gm)) {
            names.add(name!);
          }
        }
      }
    }
  };
  walk(new URL('src/worker/', root));
  return names;
}

describe('the secrets a deploy needs', () => {
  it('names every secret the server reads, and none it does not', () => {
    const inCode = secretsInCode();
    const listed = [...list.production, ...list.stagingOnly, ...Object.keys(list.optional)];
    expect(inCode.size).toBeGreaterThan(10);
    expect([...inCode].sort()).toEqual([...new Set(listed)].sort());
    expect(new Set(listed).size).toBe(listed.length);
  });
});

describe('the check before a deploy', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nasaq-secrets-'));
  const fake = join(dir, 'fake-wrangler.mjs');
  // A fake Wrangler: lists the names in FAKE_SECRETS, or fails as Cloudflare does for no Worker.
  writeFileSync(
    fake,
    [
      "if (process.env.FAKE_NO_WORKER) { console.error('This Worker does not exist on your account. [code: 10007]'); process.exit(1); }",
      'if (process.env.FAKE_BROKEN) { console.error(\'Command "wrangler" not found\'); process.exit(1); }',
      "if (process.env.FAKE_NOTICE) console.log('▲ [WARNING] A newer Wrangler [4.200] is out.');",
      "const names = JSON.parse(process.env.FAKE_SECRETS ?? '[]');",
      "console.log(JSON.stringify(names.map((name) => ({ name, type: 'secret_text' }))));",
    ].join('\n'),
  );
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  function check(target: string, fakeEnv: Record<string, string>) {
    try {
      const out = execFileSync(process.execPath, ['scripts/check-secrets.mjs'], {
        cwd: new URL('.', root),
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          ...process.env,
          TARGET: target,
          WRANGLER: `${process.execPath} ${fake}`,
          ...fakeEnv,
        },
      });
      return { code: 0, out };
    } catch (err) {
      const e = err as { status: number; stdout: string };
      return { code: e.status, out: e.stdout };
    }
  }

  it('lets the deploy go on when every secret is set', () => {
    const all = JSON.stringify([...list.production, ...list.stagingOnly]);
    for (const target of ['production', 'staging']) {
      const { code, out } = check(target, { FAKE_SECRETS: all });
      expect(code).toBe(0);
      expect(out).toContain('secrets the');
      expect(out).not.toContain('::');
    }
  });

  it('stops production when one is missing, naming it and how to set it', () => {
    const some = JSON.stringify(list.production.filter((name) => name !== 'OTPIQ_API_KEY'));
    const { code, out } = check('production', { FAKE_SECRETS: some });
    expect(code).toBe(1);
    expect(out).toContain(
      '::error::Secret OTPIQ_API_KEY is not set on production: cd apps/studio && pnpm exec wrangler secret put OTPIQ_API_KEY --env production',
    );
    expect(out.match(/::error::/g)).toHaveLength(1);
  });

  it('only warns on staging, which deploys by itself after every merge', () => {
    const { code, out } = check('staging', { FAKE_SECRETS: JSON.stringify(list.production) });
    expect(code).toBe(0);
    expect(out).toContain('::warning::Secret STAGING_RUN_TOKEN is not set on staging');
  });

  it('stops production when its Worker does not exist yet: every secret is missing', () => {
    const { code, out } = check('production', { FAKE_NO_WORKER: '1' });
    expect(code).toBe(1);
    expect(out.match(/::error::Secret /g)).toHaveLength(list.production.length);
  });

  it('reads the list after a notice that has brackets in it', () => {
    const all = JSON.stringify([...list.production, ...list.stagingOnly]);
    const { code, out } = check('production', { FAKE_SECRETS: all, FAKE_NOTICE: '1' });
    expect(code).toBe(0);
    expect(out).not.toContain('::');
  });

  it('says it could not ask when Wrangler fails another way, not that secrets are missing', () => {
    const production = check('production', { FAKE_BROKEN: '1' });
    expect(production.code).toBe(1);
    expect(production.out).toContain('::error::Could not list the production secrets');
    expect(production.out).not.toContain('Secret ');
    const staging = check('staging', { FAKE_BROKEN: '1' });
    expect(staging.code).toBe(0);
    expect(staging.out).toContain('::warning::Could not list the staging secrets');
  });
});
