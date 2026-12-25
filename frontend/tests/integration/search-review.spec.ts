/**
 * Bilan de la recherche contre le vrai backend : ce qu'il manque pour un premier
 * bilan, une source qui se détache, puis un entretien déclaré qui change un taux.
 */
import type { Page } from '@playwright/test';
import { api, expect, registerAndOnboard, test } from './helpers';

async function add(page: Page, count: number, status: string, source: string): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const { id } = await api<{ id: string }>(page, 'post', '/api/applications', {
      company: `${source} ${i}`,
      job_title: 'Chargée de mission',
      status,
      source,
    });
    ids.push(id);
  }
  return ids;
}

test('the review goes from the first applications to a conclusion', async ({ page }) => {
  await registerAndOnboard(page);
  await add(page, 1, 'applied', 'linkedin');
  await page.goto('/app/applications?view=review');
  await expect(
    page.getByText('Encore 2 candidatures à envoyer pour un premier bilan.'),
  ).toBeVisible();

  const [waiting] = await add(page, 7, 'applied', 'linkedin');
  await add(page, 3, 'interview', 'referral');
  await add(page, 1, 'rejected', 'referral');
  await page.reload();
  await expect(
    page.getByRole('heading', { name: /^Ce qui marche le mieux.: la recommandation\.$/ }),
  ).toBeVisible();
  const linkedin = page
    .getByRole('region', { name: 'Par source' })
    .getByRole('listitem')
    .filter({ hasText: 'LinkedIn' });
  await expect(linkedin).toContainText('0 sur 8');

  // Un entretien déclaré depuis une fiche se voit au retour, sans recharger.
  await page.getByRole('radio', { name: 'Liste' }).check();
  await page.locator(`a[href^="/app/applications/${waiting}"]`).click();
  await page.getByRole('button', { name: 'Déclarer un entretien' }).click();
  const drawer = page.getByRole('dialog', { name: 'Déclarer un entretien' });
  await drawer.getByRole('button', { name: "Déclarer l'entretien" }).click();
  await expect(drawer).toBeHidden();
  await page.getByRole('main').getByRole('link', { name: 'Candidatures' }).click();
  await page.getByRole('radio', { name: 'Bilan' }).check();
  await expect(linkedin).toContainText('1 sur 8');
});
