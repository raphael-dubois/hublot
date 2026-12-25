/**
 * Export Excel, contre l'API simulée : à un clic depuis les compétences comme
 * depuis les paramètres, où une phrase le distingue de l'export complet.
 */
import { expect, type Page, test } from '@playwright/test';

async function exportToExcel(page: Page) {
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exporter en Excel' }).click();
  expect((await download).suggestedFilename()).toBe('hublot-competences.xlsx');
  await expect(page.getByRole('status').getByText('Export Excel téléchargé.')).toBeVisible();
}

test('the Excel file is one click away', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Adresse e-mail').fill('alex@example.com');
  await page.getByLabel('Mot de passe', { exact: true }).fill('hublot-demo');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(/\/app$/);

  await page.goto('/app/skills');
  await exportToExcel(page);

  await page.goto('/app/settings?section=data');
  const forCounsellor = page.getByRole('region', { name: 'Exporter pour un conseiller' });
  await expect(forCounsellor.getByText(/^Un fichier Excel/)).toBeVisible();
  const wholeAccount = page.getByRole('region', { name: 'Exporter toutes mes données' });
  await expect(wholeAccount.getByText(/^Un fichier JSON/)).toBeVisible();
  await exportToExcel(page);
});
