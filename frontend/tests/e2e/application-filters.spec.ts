/**
 * Filtrer ses candidatures, contre l'API simulée : au clavier et sur téléphone,
 * et retour d'une candidature vers la liste filtrée.
 */
import { expect, type Page, test } from '@playwright/test';

async function openApplications(page: Page, search = '') {
  await page.goto('/login');
  await page.getByLabel('Adresse e-mail').fill('alex@example.com');
  await page.getByLabel('Mot de passe', { exact: true }).fill('hublot-demo');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(/\/app$/);
  await page.goto(`/app/applications${search}`);
}

test('filters apply to the board and the list, and survive a visit', async ({ page }) => {
  await openApplications(page);
  await expect(page.getByRole('link', { name: 'Marée Haute' })).toBeVisible();

  // Au clavier : le panneau s'ouvre, un choix se coche avec la barre d'espace.
  await page.getByRole('button', { name: 'Filtres' }).press('Enter');
  const choice = page.getByRole('checkbox', { name: 'Hybride 4' });
  await choice.focus();
  await page.keyboard.press('Space');
  await expect(choice).toBeChecked();
  await expect(page.getByText('4 candidatures', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Marée Haute' })).toHaveCount(0);

  await page.getByRole('radio', { name: 'Liste' }).check();
  await expect(page.getByRole('table').getByRole('link')).toHaveCount(4);

  // Une candidature ouverte, puis le lien de retour : les filtres sont toujours là.
  await page.getByRole('link', { name: 'Brume Studio' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Brume Studio');
  await page.getByRole('main').getByRole('link', { name: 'Candidatures' }).click();
  await expect(page).toHaveURL(/\?remote_policy=hybrid&view=list$/);
  await expect(page.getByRole('button', { name: 'Retirer le filtre Hybride' })).toBeVisible();

  // Le menu, lui, mène à toutes les candidatures.
  await page
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: 'Candidatures' })
    .click();
  await expect(page.getByRole('link', { name: 'Marée Haute' })).toBeVisible();
});

test('on a phone, filters open in a panel that says what they would show', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApplications(page, '?view=list');
  await page.getByRole('button', { name: 'Filtres' }).click();

  const panel = page.getByRole('dialog', { name: 'Filtres' });
  await panel.getByRole('checkbox', { name: 'Envoyée 2' }).check();
  await panel.getByRole('radio', { name: 'À faire' }).check();
  await panel.getByRole('button', { name: 'Voir 1 candidature' }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole('table').getByRole('link')).toHaveText(['Brume Studio']);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
});
