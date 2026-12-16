#!/usr/bin/env node
// Checks that the colour pairs the UI uses are readable (WCAG 2.1 AA).
// Text needs 4.5:1; borders of inputs and other UI parts need 3:1.
import { readFileSync } from 'node:fs';

const tokensFile = new URL('../packages/ui/src/styles/tokens.css', import.meta.url);
const css = readFileSync(tokensFile, 'utf8');
const tokens = Object.fromEntries(
  [...css.matchAll(/--(color-[\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map(([, name, hex]) => [name, hex]),
);

const TEXT = 4.5;
const UI = 3;
const pairs = [
  ['color-ink', 'color-surface', TEXT],
  ['color-ink', 'color-surface-raised', TEXT],
  ['color-ink', 'color-surface-high', TEXT],
  ['color-ink-muted', 'color-surface', TEXT],
  ['color-ink-muted', 'color-surface-raised', TEXT],
  ['color-ink-muted', 'color-surface-high', TEXT],
  ['color-ink-subtle', 'color-surface', TEXT],
  ['color-ink-subtle', 'color-surface-raised', TEXT],
  ['color-ink', 'color-accent-soft', TEXT],
  ['color-accent', 'color-surface', TEXT],
  ['color-accent', 'color-surface-raised', TEXT],
  ['color-accent', 'color-accent-soft', TEXT],
  ['color-on-accent', 'color-accent', TEXT],
  ['color-on-accent', 'color-accent-strong', TEXT],
  ['color-on-accent', 'color-danger', TEXT],
  ['color-on-accent', 'color-danger-strong', TEXT],
  ['color-on-secondary-container', 'color-secondary-container', TEXT],
  ['color-secondary', 'color-surface-raised', TEXT],
  ['color-ink-muted', 'color-surface-container', TEXT],
  ['color-inverse-ink', 'color-inverse-surface', TEXT],
  ['color-accent', 'color-surface-high', TEXT],
  ['color-paper-ink', 'color-paper', TEXT],
  ['color-paper-muted', 'color-paper', TEXT],
  ['color-paper-warn', 'color-paper', TEXT],
  ['color-success', 'color-success-soft', TEXT],
  ['color-success', 'color-surface-raised', TEXT],
  ['color-warning', 'color-warning-soft', TEXT],
  ['color-danger', 'color-danger-soft', TEXT],
  ['color-danger', 'color-surface-raised', TEXT],
  ['color-border-strong', 'color-surface-raised', UI],
  ['color-border-strong', 'color-surface', UI],
  ['color-focus', 'color-surface', UI],
  ['color-focus', 'color-surface-raised', UI],
  ['color-chart-1', 'color-surface-raised', UI],
  ['color-chart-2', 'color-surface-raised', UI],
  ['color-chart-3', 'color-surface-raised', UI],
];

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

let failed = false;
for (const [fg, bg, min] of pairs) {
  if (!tokens[fg] || !tokens[bg]) {
    console.error(`Missing token: ${tokens[fg] ? bg : fg}`);
    failed = true;
    continue;
  }
  const ratio = contrast(tokens[fg], tokens[bg]);
  const ok = ratio >= min;
  if (!ok) failed = true;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${ratio.toFixed(2)}:1 (needs ${min}) ${fg} on ${bg}`);
}

if (failed) process.exit(1);
