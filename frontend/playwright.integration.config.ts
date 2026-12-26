/**
 * Tests de bout en bout CONTRE LE VRAI BACKEND (suite d'intégration).
 *
 * `playwright.config.ts` teste l'interface contre l'API simulée par MSW ;
 * cette suite vérifie que le frontend et l'API Rust se comprennent vraiment
 * (routes, corps, erreurs, cookies, proxy `/api`, audio WAV).
 *
 * Sans variable, elle démarre elle-même :
 * - l'API (`cargo run -p hublot-api`, port 8090) en mode démo IA, LinkedIn
 *   configuré avec des identifiants factices, sur la base de `DATABASE_URL`
 *   (par défaut celle de `docker compose up -d db`, qui doit tourner) ;
 * - Vite (port 5175), mocks désactivés, proxy `/api` vers cette API.
 *
 * Avec `E2E_BASE_URL`, elle vise une instance déjà lancée, par exemple la
 * stack Docker locale derrière nginx, sans rien démarrer. Jamais la
 * production : chaque test crée un compte.
 */
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

const API_PORT = 8090;
const WEB_PORT = 5175;
const external = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: './tests/integration',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never', outputFolder: 'playwright-report-integration' }]]
    : 'list',
  outputDir: 'test-results-integration',
  timeout: 90_000,
  use: {
    baseURL: external ?? `http://localhost:${WEB_PORT}`,
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        // Micro factice : la réponse orale part en WAV sans matériel.
        launchOptions: {
          args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
        },
      },
    },
  ],
  webServer: external
    ? undefined
    : [
        {
          command: 'cargo run --quiet --locked -p hublot-api',
          cwd: fileURLToPath(new URL('../backend', import.meta.url)),
          url: `http://127.0.0.1:${API_PORT}/api/health`,
          reuseExistingServer: !process.env.CI,
          // La première compilation de l'API peut prendre plusieurs minutes.
          timeout: 600_000,
          env: {
            APP_ENV: 'development',
            API_HOST: '127.0.0.1',
            API_PORT: String(API_PORT),
            DATABASE_URL:
              process.env.DATABASE_URL ?? 'postgres://hublot:hublot@localhost:5433/hublot',
            FRONTEND_URL: `http://localhost:${WEB_PORT}`,
            // Réponses IA simulées tant qu'aucune clé Gemini n'est ajoutée.
            AI_DEMO_MODE: 'true',
            // Offres d'emploi inventées, ouvertes aux comptes neufs de cette suite.
            JOB_SEARCH_DEMO: 'true',
            JOB_SEARCH_ACCESS: 'everyone',
            LINKEDIN_CLIENT_ID: 'integration-client-id',
            LINKEDIN_CLIENT_SECRET: 'integration-client-secret',
            LINKEDIN_REDIRECT_URI: `http://localhost:${WEB_PORT}/api/auth/linkedin/callback`,
          },
        },
        {
          command: `npx vite --port ${WEB_PORT} --strictPort --bypass-lock`,
          url: `http://localhost:${WEB_PORT}`,
          reuseExistingServer: !process.env.CI,
          timeout: 60_000,
          env: {
            VITE_USE_MOCKS: 'false',
            VITE_API_PROXY_TARGET: `http://localhost:${API_PORT}`,
          },
        },
      ],
});
