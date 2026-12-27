/**
 * Configuration Vitest : reprend la configuration Vite et exécute les tests
 * unitaires et de composants dans jsdom, avec les handlers MSW du contrat.
 */
import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config.ts';

export default defineConfig((env) =>
  mergeConfig(
    viteConfig(env),
    defineConfig({
      test: {
        environment: 'jsdom',
        include: ['src/**/*.test.{ts,tsx}'],
        setupFiles: ['./src/test/setup.ts'],
        restoreMocks: true,
        css: {
          // Lu tel quel par `tokens.test.ts`, qui mesure les contrastes.
          include: [/design\/tokens\.css/],
          modules: { classNameStrategy: 'non-scoped' },
        },
      },
    }),
  ),
);
