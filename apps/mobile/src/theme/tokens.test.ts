import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { colors } from './tokens';

const css = readFileSync(join(__dirname, '../../../../packages/ui/src/styles/tokens.css'), 'utf8');
const webColors = Object.fromEntries(
  [...css.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map(([, name, hex]) => [
    name!.replace(/-(\w)/g, (_, c: string) => c.toUpperCase()),
    hex!.toLowerCase(),
  ]),
);

describe('design tokens', () => {
  it('has every web colour, with the same value', () => {
    expect(Object.keys(webColors).length).toBeGreaterThan(10);
    expect(colors).toEqual(webColors);
  });
});
