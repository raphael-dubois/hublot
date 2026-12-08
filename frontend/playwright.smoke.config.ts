/**
 * Vérification après déploiement (`npm run e2e:smoke`) : quelques tests en
 * lecture seule contre une instance en ligne, par défaut la production
 * (https://hublot.rdubois.eu). Aucun compte n'est créé.
 *
 * Lancée par le workflow `deploy` juste après chaque mise en production ;
 * `SMOKE_URL` vise une autre instance (stack Docker locale, par exemple).
 */
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/smoke',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  // Juste après un déploiement, Cloudflare ou le tunnel peuvent hésiter.
  retries: 2,
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never', outputFolder: 'playwright-report-smoke' }]]
    : 'list',
  outputDir: 'test-results-smoke',
  timeout: 30_000,
  use: {
    baseURL: process.env.SMOKE_URL ?? 'https://hublot.rdubois.eu',
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
