/**
 * Le Studio montre les vrais composants de Hublot avec un faux échange, et
 * les micro-interactions dans chacune de leurs variantes.
 */
import { expect, test } from '@playwright/test';

test('the Studio runs a fake exchange with the real assistant', async ({ page }) => {
  await page.goto('/studio#chatbot');
  const demo = page.locator('#chatbot');
  await demo.getByRole('button', { name: "Ouvrir Hublot AI, l'assistant" }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Hublot AI' });
  await expect(dialog.getByText('Bonjour Alex.')).toBeVisible();
  await dialog
    .getByRole('textbox', { name: 'Écrire à Hublot AI' })
    .fill('Quelles relances faire ?');
  await page.keyboard.press('Enter');
  await expect(dialog.getByText('Hublot AI réfléchit')).toBeVisible();
  await expect(dialog.getByText(/Deux candidatures attendent une relance/)).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /^Hublot AI a répondu/ })).toBeAttached();
});

test('the Studio shows every micro-interaction', async ({ page }) => {
  await page.goto('/studio#micro');
  const micro = page.locator('#micro');
  for (const name of ['Chargement', 'Confirmation', 'Erreur', 'Révélation du score']) {
    await expect(micro.getByRole('list', { name })).toBeVisible();
  }
  await micro.getByRole('button', { name: 'Afficher une confirmation' }).click();
  await expect(page.getByRole('status').getByText('Note enregistrée.')).toBeVisible();
});
