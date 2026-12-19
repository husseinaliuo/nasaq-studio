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

  it("colours the phone browser's bar like the header under it", () => {
    const tokens = readFileSync(
      new URL('../../../../packages/ui/src/styles/tokens.css', import.meta.url),
      'utf8',
    );
    const header = tokens.match(/--color-surface-raised:\s*(#[0-9a-f]{6})\b/i)?.[1];
    expect(header).toBeDefined();
    expect(html).toContain(`<meta name="theme-color" content="${header}" />`);
  });
});

describe('public/_headers', () => {
  // Cloudflare sends these with every page (the owner's security review, 19 Dec 2026). The API
  // sends the same from the Worker (src/worker/shield.test.ts).
  const headers = readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8');
  const forEveryPage = headers.split('\n\n')[0]!;

  it('tells the browser: HTTPS for a year, never inside a frame, scripts from the site only', () => {
    expect(forEveryPage.startsWith('/*\n')).toBe(true);
    expect(forEveryPage).toContain(
      'Strict-Transport-Security: max-age=31536000; includeSubDomains',
    );
    expect(forEveryPage).toContain('X-Frame-Options: DENY');
    expect(forEveryPage).toContain('X-Content-Type-Options: nosniff');
    expect(forEveryPage).toContain("script-src 'self';");
    expect(forEveryPage).toContain("frame-ancestors 'none'");
  });
});
