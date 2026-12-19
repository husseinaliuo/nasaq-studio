#!/usr/bin/env node
// Before a deploy: is every secret the server needs set on the target Worker? (The owner's
// security review, 19 Dec 2026.) It asks Cloudflare for the secrets' names only, never a value.
// Production stops when one is missing; staging only warns, so its automatic deploy goes on.
//   TARGET=production node scripts/check-secrets.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const target = process.env.TARGET ?? process.argv[2];
if (target !== 'staging' && target !== 'production') {
  console.error('Usage: TARGET=staging|production node scripts/check-secrets.mjs');
  process.exit(2);
}
const strict = target === 'production';
const list = JSON.parse(readFileSync(new URL('../required-secrets.json', import.meta.url), 'utf8'));
const needed = strict ? list.production : [...list.production, ...list.stagingOnly];

/** A GitHub Actions annotation: an error stops production, a warning only marks staging. */
const say = (message) => console.log(`::${strict ? 'error' : 'warning'}::${message}`);

// The tests put a fake Wrangler here; the deploy uses the project's own.
const [command, ...prefix] = (process.env.WRANGLER ?? 'pnpm exec wrangler').split(' ');

let names;
try {
  const out = execFileSync(
    command,
    [...prefix, 'secret', 'list', '--env', target, '--format', 'json'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
  // Wrangler may print notices before the list: the list is the last JSON array.
  const json = out.slice(out.indexOf('['));
  names = new Set(JSON.parse(json).map((secret) => secret.name));
} catch (err) {
  const text = `${err.stdout ?? ''}${err.stderr ?? ''}${err.message ?? ''}`;
  if (/10007|does not exist|not found/i.test(text)) {
    // No Worker yet: nothing is set. `wrangler secret put` makes the Worker with its first secret.
    names = new Set();
  } else {
    say(
      `Could not list the ${target} secrets: ${text.split('\n').find((l) => l.trim()) ?? 'no answer'}`,
    );
    process.exit(strict ? 1 : 0);
  }
}

const missing = needed.filter((name) => !names.has(name));
if (missing.length === 0) {
  console.log(`All ${needed.length} secrets the ${target} Worker needs are set.`);
  process.exit(0);
}
for (const name of missing) {
  say(
    `Secret ${name} is not set on ${target}: cd apps/studio && pnpm exec wrangler secret put ${name} --env ${target}`,
  );
}
console.log(`${missing.length} of ${needed.length} secrets missing on ${target}.`);
process.exit(strict ? 1 : 0);
