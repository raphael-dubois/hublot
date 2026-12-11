/**
 * Connexion LinkedIn contre le vrai backend (lancé avec des identifiants
 * factices, voir `playwright.integration.config.ts`) : départ vers LinkedIn,
 * cookie d'état, puis codes d'erreur réels expliqués par la page de retour.
 * Aucun appel n'atteint LinkedIn.
 */
import { expect, test } from './helpers';

test.beforeEach(async ({ page }) => {
  const config = (await (await page.request.get('/api/config')).json()) as {
    linkedin_enabled: boolean;
  };
  test.skip(!config.linkedin_enabled, 'LinkedIn non configuré sur cette instance');
});

test('the LinkedIn button starts the OAuth flow on the API', async ({ page, baseURL }) => {
  await page.goto('/login');
  const button = page.getByRole('link', { name: 'Continuer avec LinkedIn' });
  await expect(button).toHaveAttribute('href', '/api/auth/linkedin/start?mode=login');

  const start = await page.request.get('/api/auth/linkedin/start?mode=login', { maxRedirects: 0 });
  expect(start.status()).toBe(302);
  const location = new URL(start.headers()['location'] ?? '');
  expect(location.origin + location.pathname).toBe(
    'https://www.linkedin.com/oauth/v2/authorization',
  );
  expect(location.searchParams.get('redirect_uri')).toBe(`${baseURL}/api/auth/linkedin/callback`);
  expect(location.searchParams.get('scope')).toBe('openid profile email');
  expect(start.headers()['set-cookie']).toMatch(/hublot_oauth=.*HttpOnly/i);
});

test('a cancelled LinkedIn login is explained', async ({ page }) => {
  // Le cookie d'état posé au départ accompagne le retour de LinkedIn.
  await page.request.get('/api/auth/linkedin/start?mode=login', { maxRedirects: 0 });
  await page.goto('/api/auth/linkedin/callback?error=user_cancelled_login');
  await expect(page).toHaveURL(/\/auth\/linkedin\/done\?status=error&code=LINKEDIN_CANCELLED$/);
  await expect(
    page.getByRole('heading', { name: 'Connexion avec LinkedIn annulée.' }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'Revenir à la connexion' })).toBeVisible();
});

test('an expired LinkedIn request is explained', async ({ page }) => {
  // Sans cookie d'état (expiré, ou retour dans un autre navigateur).
  await page.goto('/api/auth/linkedin/callback?code=abc&state=inconnu');
  await expect(page).toHaveURL(/code=LINKEDIN_STATE_INVALID$/);
  await expect(page.getByText(/La demande de connexion a expiré/)).toBeVisible();
});
