import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import nasaq from './tooling/eslint/nasaq-rules.js';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.wrangler/**',
      '**/coverage/**',
      '**/e2e-results/**',
      '**/playwright-report/**',
      'apps/studio/worker-configuration.d.ts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{js,mjs,ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node },
    },
  },
  {
    files: ['**/*.tsx'],
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    // The promises of section 9 of the build plan, for app and design-system code.
    files: ['apps/*/src/**/*.{ts,tsx}', 'packages/*/src/**/*.{ts,tsx}'],
    plugins: { nasaq },
    rules: {
      'nasaq/no-hardcoded-ui-text': 'error',
      'nasaq/no-arabic-literal': 'error',
      'nasaq/no-physical-style': 'error',
    },
  },
  {
    // Tests may quote Arabic text to check what the user sees.
    files: ['**/*.test.{ts,tsx}', '**/e2e/**'],
    rules: {
      'nasaq/no-hardcoded-ui-text': 'off',
      'nasaq/no-arabic-literal': 'off',
    },
  },
);
