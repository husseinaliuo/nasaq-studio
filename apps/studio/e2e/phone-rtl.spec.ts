import { expect, test, type Page } from '@playwright/test';
import arIQ from '../../../packages/i18n/src/locales/ar-IQ.json' with { type: 'json' };

async function expectFitsScreen(page: Page) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth, 'nothing should make the page scroll sideways').toBeLessThanOrEqual(
    clientWidth,
  );
}

async function expectArabicRtl(page: Page) {
  const html = page.locator('html');
  await expect(html).toHaveAttribute('dir', 'rtl');
  await expect(html).toHaveAttribute('lang', 'ar-IQ');
  await expect(page).toHaveTitle(arIQ.app.name);
}

test('home page: Arabic, right to left, fits a 360px phone, ready to make a video', async ({
  page,
}) => {
  await page.goto('/');
  await expectArabicRtl(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(arIQ.start.greeting);
  await expect(page.getByLabel(arIQ.start.promptLabel)).toBeVisible();
  await expect(page.getByRole('button', { name: arIQ.start.make })).toBeVisible();
  await expectFitsScreen(page);

  // Not one English letter in front of the user.
  const visibleText = await page.locator('body').innerText();
  expect(visibleText).not.toMatch(/[A-Za-z]/);

  await page.screenshot({ path: 'e2e-results/home-360.png', fullPage: true });
});

test('on a phone the main places sit in a bar at the bottom of the screen', async ({ page }) => {
  await page.goto('/');
  // The header's copy of the places is hidden on a phone, so only the bar is found.
  const bar = page.getByRole('navigation', { name: arIQ.tabs.nav });
  await expect(bar).toBeVisible();
  await expect(bar.getByRole('link', { name: arIQ.tabs.create })).toBeVisible();
  const box = await bar.boundingBox();
  expect(Math.round(box!.y + box!.height)).toBe(page.viewportSize()!.height);
});

test('a visitor who makes a video signs in first, and keeps what they wrote', async ({ page }) => {
  const idea = 'إعلان سريع لمقهى بشارع المتنبي';
  await page.goto('/');
  await page.getByLabel(arIQ.start.promptLabel).fill(idea);
  await page.getByRole('button', { name: arIQ.start.make }).click();
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fnew$/);
  await expect(page.getByRole('heading', { name: arIQ.auth.title, level: 1 })).toBeVisible();

  await page.goBack();
  await expect(page.getByLabel(arIQ.start.promptLabel)).toHaveValue(idea);
});

test('status page: the team sees the services up', async ({ page }) => {
  await page.goto('/status');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(arIQ.status.title);
  await expect(page.getByText(arIQ.status.allGood)).toBeVisible();
  await expectFitsScreen(page);
});

test('design page: every section shows and nothing overflows at 360px', async ({ page }) => {
  await page.goto('/design');
  await expectArabicRtl(page);
  for (const heading of [arIQ.design.colors, arIQ.design.typography, arIQ.design.components]) {
    await expect(page.getByRole('heading', { name: heading })).toBeVisible();
  }
  await expectFitsScreen(page);
  await page.screenshot({ path: 'e2e-results/design-360.png', fullPage: true });
});

test('direction-aware icons point the right way in Arabic', async ({ page }) => {
  await page.goto('/design');
  const transforms = await page
    .locator('svg[class*="directional"]')
    .evaluateAll((icons) => icons.map((icon) => getComputedStyle(icon).transform));
  expect(transforms.length).toBeGreaterThan(0);
  // scaleX(-1) is matrix(-1, 0, 0, 1, 0, 0)
  for (const transform of transforms) expect(transform).toBe('matrix(-1, 0, 0, 1, 0, 0)');
});

test('in-app links move between pages without a reload', async ({ page }) => {
  await page.goto('/status');
  await page.getByRole('link', { name: arIQ.status.designLink }).click();
  await expect(page).toHaveURL(/\/design$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(arIQ.design.title);
});

test('unknown pages explain themselves in Arabic', async ({ page }) => {
  await page.goto('/no-such-page');
  await expect(page.getByText(arIQ.errors.notFound)).toBeVisible();
  await expectFitsScreen(page);
});

test('API health answers from the same address', async ({ request }) => {
  const res = await request.get('/api/health');
  expect(res.status()).toBe(200);
  expect(await res.json()).toMatchObject({
    ok: true,
    env: 'development',
    checks: { database: 'ok', storage: 'ok' },
  });
});

test('sign-in page: phone field typed left to right, fits a 360px phone', async ({ page }) => {
  await page.goto('/sign-in');
  await expectArabicRtl(page);
  await expect(page.getByRole('heading', { name: arIQ.auth.title, level: 1 })).toBeVisible();
  const phone = page.getByLabel(arIQ.auth.phoneLabel);
  await expect(phone).toHaveAttribute('dir', 'ltr');
  await expect(page.getByRole('button', { name: arIQ.auth.sendCode })).toBeVisible();
  await expectFitsScreen(page);
  await page.screenshot({ path: 'e2e-results/sign-in-360.png', fullPage: true });
});
