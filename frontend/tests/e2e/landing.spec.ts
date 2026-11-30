/**
 * Test de fumée de la page d'accueil (API simulée par MSW, sans backend).
 */
import { expect, test } from '@playwright/test';
import { captureForReadme } from './helpers';

test('landing page shows the promise and leads to registration', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Toutes vos opportunités, une seule fenêtre.',
  );
  await expect(page.getByRole('heading', { name: 'Chercher' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Décrocher' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Évoluer' })).toBeVisible();
  await expect(page.getByRole('heading', { name: "La salle d'entretien" })).toBeVisible();

  await page.getByRole('main').getByRole('link', { name: 'Créer mon compte' }).first().click();
  await expect(page).toHaveURL(/\/register$/);
});

test('private pages redirect to login and keep the requested page', async ({ page }) => {
  await page.goto('/app/journal');

  await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fjournal$/);
});

test('captures the landing page for the README', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  await captureForReadme(page, 'screenshot-landing.png');
});
