#!/usr/bin/env node
// Pre-commit hook: scans the files staged for commit for keys and passwords.
// A commit with a secret in it is stopped before it reaches git history.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const staged = execFileSync(
  'git',
  ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'],
  {
    encoding: 'utf8',
  },
)
  .split('\0')
  .filter((file) => file && existsSync(file));

if (staged.length === 0) process.exit(0);

const result = spawnSync(
  'pnpm',
  ['exec', 'secretlint', '--secretlintignore', '.secretlintignore', '--', ...staged],
  { stdio: 'inherit' },
);

if (result.status !== 0) {
  console.error('\nThe commit was stopped: a file looks like it contains a secret.');
  console.error('Keys belong in Cloudflare or GitHub settings, never in git.');
  process.exit(result.status ?? 1);
}
