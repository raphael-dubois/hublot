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
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(/\/app$/);
}

test('captures the dashboard', async ({ page }) => {
  await loginAsDemo(page);
  await expect(page.getByText(/Vos trois derniers entretiens/)).toBeVisible();

  await captureForReadme(page, 'screenshot-dashboard.png');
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
