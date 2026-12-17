import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { colors } from './tokens';

type ColorName = keyof typeof colors;

/*
 * The app has its own palette, "Midnight Cinema", while the web studio keeps the shared tokens in
 * packages/ui. The app still offers every colour name the web has, so the two stay in step.
 */
const css = readFileSync(join(__dirname, '../../../../packages/ui/src/styles/tokens.css'), 'utf8');
const webNames = [...css.matchAll(/--color-([\w-]+):\s*#[0-9a-f]{6}\b/gi)].map(([, name]) =>
  name!.replace(/-(\w)/g, (_, c: string) => c.toUpperCase()),
);

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

// WCAG 2.1 AA: text needs 4.5:1; borders, focus rings and chart lines need 3:1.
const TEXT = 4.5;
const UI = 3;
const pairs: [ColorName, ColorName, number][] = [
  ['ink', 'surface', TEXT],
  ['ink', 'surfaceRaised', TEXT],
  ['ink', 'surfaceHigh', TEXT],
  ['ink', 'surfaceBar', TEXT],
  ['ink', 'accentSoft', TEXT],
  ['inkMuted', 'surface', TEXT],
  ['inkMuted', 'surfaceRaised', TEXT],
  ['inkMuted', 'surfaceHigh', TEXT],
  ['inkMuted', 'surfaceContainer', TEXT],
  ['inkMuted', 'surfaceBar', TEXT],
  ['inkMuted', 'surfaceDim', TEXT],
  ['inkSubtle', 'surface', TEXT],
  ['inkSubtle', 'surfaceRaised', TEXT],
  ['inkSubtle', 'surfaceHigh', TEXT],
  ['accent', 'surface', TEXT],
  ['accent', 'surfaceRaised', TEXT],
  ['accent', 'surfaceHigh', TEXT],
  ['accent', 'surfaceBar', TEXT],
  ['accent', 'accentSoft', TEXT],
  ['onAccent', 'accent', TEXT],
  ['onAccent', 'accentStrong', TEXT],
  ['onAccent', 'accentGradientStart', TEXT],
  ['onAccent', 'accentGradientEnd', TEXT],
  ['onAccent', 'danger', TEXT],
  ['onAccent', 'dangerStrong', TEXT],
  ['secondary', 'surface', TEXT],
  ['secondary', 'surfaceRaised', TEXT],
  ['onSecondaryContainer', 'secondaryContainer', TEXT],
  ['inverseInk', 'inverseSurface', TEXT],
  ['paperInk', 'paper', TEXT],
  ['paperMuted', 'paper', TEXT],
  ['paperWarn', 'paper', TEXT],
  ['success', 'successSoft', TEXT],
  ['success', 'surfaceRaised', TEXT],
  ['warning', 'warningSoft', TEXT],
  ['warning', 'surfaceRaised', TEXT],
  ['danger', 'dangerSoft', TEXT],
  ['danger', 'surfaceRaised', TEXT],
  ['borderStrong', 'surface', UI],
  ['borderStrong', 'surfaceRaised', UI],
  ['focus', 'surface', UI],
  ['focus', 'surfaceRaised', UI],
  ['focus', 'paper', UI],
  ['chart1', 'surfaceRaised', UI],
  ['chart2', 'surfaceRaised', UI],
  ['chart3', 'surfaceRaised', UI],
];

describe('design tokens', () => {
  it('has every colour name the web has', () => {
    expect(webNames.length).toBeGreaterThan(10);
    for (const name of webNames) expect(colors).toHaveProperty(name);
  });

  it.each(pairs)('%s on %s is readable', (fg, bg, min) => {
    expect(contrast(colors[fg], colors[bg])).toBeGreaterThanOrEqual(min);
  });

  it('gives the app config the dark page colour behind the icon, the splash and the app', () => {
    const config = readFileSync(join(__dirname, '../../app.config.ts'), 'utf8');
    const brand = config.match(
      /const BRAND = \{ mark: '(#[0-9a-f]{6})', surface: '(#[0-9a-f]{6})' \}/,
    );
    expect(brand?.[1]).toBe(colors.surface);
    expect(brand?.[2]).toBe(colors.surface);
  });
});
