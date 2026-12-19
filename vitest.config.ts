import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'i18n',
          root: './packages/i18n',
          environment: 'node',
        },
      },
      {
        test: {
          name: 'api-contract',
          root: './packages/api',
          environment: 'node',
        },
      },
      {
        test: {
          name: 'gateway',
          root: './packages/gateway',
          environment: 'node',
        },
      },
      {
        test: {
          name: 'scenario',
          root: './packages/scenario',
          environment: 'node',
        },
      },
      {
        test: {
          name: 'assembly',
          root: './packages/assembly',
          environment: 'node',
          testTimeout: 120_000,
        },
      },
      {
        test: {
          name: 'ui',
          root: './packages/ui',
          environment: 'jsdom',
        },
      },
      {
        test: {
          name: 'api',
          root: './apps/studio',
          include: ['src/worker/**/*.test.ts', 'scripts/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'web',
          root: './apps/studio',
          include: ['src/client/**/*.test.{ts,tsx}'],
          environment: 'jsdom',
        },
      },
    ],
  },
});
