import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
// Lets a machine with Chrome already installed skip the browser download.
const executablePath = process.env.CHROME_PATH;

export default defineConfig({
  testDir: './e2e',
  outputDir: './e2e-results',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'ar-IQ',
    timezoneId: 'Asia/Baghdad',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      // The smallest phone we design for: 360px wide.
      name: 'phone-360',
      use: {
        ...devices['Pixel 5'],
        viewport: { width: 360, height: 740 },
        ...(executablePath ? { launchOptions: { executablePath } } : {}),
      },
    },
  ],
  webServer: {
    command: `pnpm preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
