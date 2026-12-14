#!/usr/bin/env node
// Fails when a stylesheet uses left/right instead of logical directions (start/end).
// Arabic pages run right to left, so a physical "left" ends up on the wrong side.
// Escape hatch for a real exception: put `/* logical-css-ignore */` right before the line.
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import postcss from 'postcss';

const ROOT = new URL('..', import.meta.url).pathname;
const SCAN = ['apps', 'packages'];
const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  '.wrangler',
  'e2e-results',
  'playwright-report',
]);

const PHYSICAL_PROPERTY =
  /^(margin|padding|border|scroll-margin|scroll-padding)-(left|right)(-|$)|^(left|right)$|^border-(top|bottom)-(left|right)-radius$/;
const DIRECTIONAL_VALUE_PROPERTY = /^(text-align|float|clear|caption-side)$/;

function* cssFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* cssFiles(path);
    else if (entry.name.endsWith('.css')) yield path;
  }
}

const problems = [];
for (const top of SCAN) {
  for (const file of cssFiles(join(ROOT, top))) {
    const root = postcss.parse(readFileSync(file, 'utf8'), { from: file });
    root.walkDecls((decl) => {
      const previous = decl.prev();
      if (previous?.type === 'comment' && previous.text.trim() === 'logical-css-ignore') return;
      const prop = decl.prop.toLowerCase();
      const where = `${relative(ROOT, file)}:${decl.source?.start?.line ?? '?'}`;
      if (PHYSICAL_PROPERTY.test(prop)) {
        problems.push(`${where}  "${prop}" → use the inline-start/inline-end version`);
      } else if (DIRECTIONAL_VALUE_PROPERTY.test(prop) && /\b(left|right)\b/i.test(decl.value)) {
        problems.push(`${where}  "${prop}: ${decl.value}" → use start/end`);
      } else if (/\bto (left|right)\b/i.test(decl.value)) {
        problems.push(`${where}  gradient "to left/right" → use an angle such as 90deg`);
      }
    });
  }
}

if (problems.length > 0) {
  console.error('Physical (left/right) CSS found. Use logical properties instead:\n');
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}
console.log('Logical CSS check passed.');
