// Configuration ESLint (format « flat ») : règles TypeScript avec typage,
// règles des hooks React et du Fast Refresh de Vite.
import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig([
  globalIgnores([
    'dist',
    'coverage',
    'playwright-report',
    'playwright-report-integration',
    'playwright-report-smoke',
    'test-results',
    'test-results-integration',
    'test-results-smoke',
    'public/mockServiceWorker.js',
    'scripts/**',
    'eslint.config.js',
  ]),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommendedTypeChecked,
      reactHooks.configs.flat['recommended-latest'],
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2023,
      globals: globals.browser,
      parserOptions: {
        project: ['./tsconfig.json', './tsconfig.node.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Les gestionnaires d'événements React peuvent être asynchrones.
      '@typescript-eslint/no-misused-promises': [
        'error',
        { checksVoidReturn: { attributes: false } },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['*.config.ts', 'tests/e2e/**/*.ts', 'tests/integration/**/*.ts', 'tests/smoke/**/*.ts'],
    languageOptions: { globals: globals.node },
  },
  {
    // Les fichiers de test et de mocks exportent des utilitaires, pas des composants.
    files: ['src/**/*.test.{ts,tsx}', 'src/test/**', 'src/mocks/**'],
    rules: { 'react-refresh/only-export-components': 'off' },
  },
]);
