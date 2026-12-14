// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('index.html', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

  it('sets the page to Arabic, right to left', () => {
    expect(html).toMatch(/<html lang="ar-IQ" dir="rtl">/);
  });

  it('takes its words from the strings file, not from the HTML', () => {
    expect(html).toContain('<title>%APP_NAME%</title>');
    expect(html).not.toMatch(/[\u0600-\u06FF]/);
  });
});
