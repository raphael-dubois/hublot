/**
 * Vérification après déploiement, en lecture seule : l'application se charge
 * sans erreur à travers Cloudflare, le tunnel et nginx, l'API répond sur le
 * même domaine (base comprise), et les protections d'en-têtes sont en place.
 */
import { expect, test } from '@playwright/test';

test('the API answers on the same origin, with its database', async ({ request }) => {
  const health = await request.get('/api/health');
  expect(health.status()).toBe(200);
  expect(await health.json()).toEqual({ status: 'ok', database: 'ok' });

  const config = await request.get('/api/config');
  expect(config.ok()).toBe(true);
  expect(await config.json()).toMatchObject({ app_name: 'Hublot' });

  // Une route inconnue répond au format d'erreur du contrat, pas en HTML.
  const unknown = await request.get('/api/route-inexistante');
  expect(unknown.status()).toBe(404);
  expect(await unknown.json()).toMatchObject({ error: { code: 'NOT_FOUND' } });

  // Sans session : 401 au format du contrat (cookie de session exigé).
  const me = await request.get('/api/auth/me');
  expect(me.status()).toBe(401);
  expect(await me.json()).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });
});

test('the application loads without errors and protects itself', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(`page: ${error.message}`));
  page.on('console', (message) => {
    // Le 401 de /api/auth/me est attendu pour un visiteur non connecté.
    if (message.type() === 'error' && !message.text().includes('status of 401'))
      problems.push(`console: ${message.text()}`);
  });
  page.on('requestfailed', (request) =>
    problems.push(`request: ${request.url()} ${request.failure()?.errorText ?? ''}`),
  );

  const response = await page.goto('/');
  expect(response?.status()).toBe(200);
  const headers = response?.headers() ?? {};
  expect(headers['content-security-policy']).toContain("default-src 'self'");
  // Les scripts restent limités : aucun script en ligne sans le nonce du jour.
  expect(headers['content-security-policy']).toMatch(/script-src 'self' 'nonce-[0-9a-f]{32}'/);
  expect(headers['content-security-policy']).not.toMatch(/script-src[^;]*'unsafe-inline'/);
  expect(headers['x-content-type-options']).toBe('nosniff');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Toutes vos opportunités, une seule fenêtre.',
  );

  // Chaque page finit ses requêtes (polices, `/api/auth/me`) avant la
  // suivante : une requête annulée par la navigation n'est pas une panne.
  await page.waitForLoadState('networkidle');

  // Une adresse profonde est servie par l'application (routage côté client).
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Bon retour.' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.goto('/app/journal');
  await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fjournal$/);
  await page.waitForLoadState('networkidle');

  expect(problems).toEqual([]);
});
