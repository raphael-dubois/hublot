import { defineConfig, devices } from '@playwright/test';

const PORT = 5174;
export default defineConfig({
  testDir: './tests/captures',
  fullyParallel: true,
  workers: 2,
  reporter: 'list',
  timeout: 90_000,
  use: { baseURL: `http://localhost:${PORT}`, locale: 'fr-FR', timezoneId: 'Europe/Paris' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    command: `npx vite --port ${PORT} --strictPort --bypass-lock`,
    url: `http://localhost:${PORT}`,
    timeout: 60_000,
    env: { VITE_USE_MOCKS: 'true' },
  },
});
