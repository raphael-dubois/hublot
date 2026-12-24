/**
 * Captures d'écran du README, prises sur le compte de démonstration du
 * backend simulé (données pré-remplies) avec le mouvement réduit.
 */
import { expect, type Page, test } from '@playwright/test';
import { captureForReadme } from './helpers';

async function loginAsDemo(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/login');
  await page.getByLabel('Adresse e-mail').fill('alex@example.com');
  await page.getByLabel('Mot de passe', { exact: true }).fill('hublot-demo');
  // Hublot lit tout seul l'annonce de démonstration : la capture attend la fin.
  const read = page.waitForResponse((response) => response.url().endsWith('/analyze'));
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(/\/app$/);
  await read;
  await expect(page.getByText('Hublot lit une annonce')).toHaveCount(0);
}

test('captures the dashboard', async ({ page }) => {
  await loginAsDemo(page);
  await expect(page.getByText(/Vos trois derniers entretiens/)).toBeVisible();

  await captureForReadme(page, 'screenshot-dashboard.png');
});

test('captures the dashboard in the dark theme', async ({ page }) => {
  // Appareil réglé en sombre : Hublot suit son réglage (thème automatique).
  await page.emulateMedia({ colorScheme: 'dark' });
  await loginAsDemo(page);
  await expect(page.getByText(/Vos trois derniers entretiens/)).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await captureForReadme(page, 'screenshot-dashboard-dark.png');
});

test('captures the applications board', async ({ page }) => {
  await loginAsDemo(page);
  await page
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: 'Candidatures' })
    .click();
  await expect(page.getByRole('link', { name: 'Océane Logistique' })).toBeVisible();

  await captureForReadme(page, 'screenshot-applications.png');
});
