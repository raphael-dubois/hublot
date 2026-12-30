/**
 * Comparer deux annonces, contre l'API simulée : depuis la liste, puis depuis une
 * candidature, avec l'avis de Hublot AI qui arrive sans clic. Et au téléphone.
 */
import { expect, type Page, test } from '@playwright/test';

async function loginAsDemo(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Adresse e-mail').fill('alex@example.com');
  await page.getByLabel('Mot de passe', { exact: true }).fill('hublot-demo');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(/\/app$/);
}

const row = (page: Page, title: string) =>
  page.getByRole('row').filter({ has: page.getByRole('rowheader', { name: title, exact: true }) });

/** Deux candidatures cochées dans la liste, puis comparées. */
async function compareFromTheList(page: Page, first: string, second: string) {
  await page.goto('/app/applications?view=list');
  for (const company of [first, second])
    await page.getByRole('checkbox', { name: `Comparer ${company}` }).check({ force: true });
  await page
    .getByRole('group', { name: 'Comparaison' })
    .getByRole('link', { name: 'Comparer' })
    .click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Comparer deux annonces');
}

test('two offers are compared from the list, then from an application', async ({ page }) => {
  await loginAsDemo(page);
  await compareFromTheList(page, 'Océane Logistique', 'Phare Énergie');

  // Ce qui les sépare, face à face ; ce qu'elles partagent, une seule fois.
  await expect(row(page, 'Télétravail').getByRole('cell')).toHaveText(['Hybride', 'Sur site']);
  await expect(row(page, 'Salaire').getByRole('cell')).toHaveText(['38-42 k€', 'Non renseigné']);
  await expect(row(page, 'Contrat').getByRole('cell')).toHaveText(['CDI']);

  // Hublot AI lit l'annonce qui ne l'était pas, puis donne son avis, sans clic.
  const verdict = page.getByText('Océane Logistique se détache : télétravail.', { exact: true });
  await expect(page.getByText('Hublot AI compare ces deux annonces…')).toBeVisible();
  await expect(verdict).toBeVisible();
  await expect(
    page.getByRole('columnheader').filter({ hasText: 'Conseil de Hublot AI' }),
  ).toContainText('Océane Logistique');
  await expect(
    page.getByText('Phare Énergie : quelle est la fourchette de salaire ?'),
  ).toBeVisible();

  // L'avis est gardé : revenir plus tard ne le redemande pas.
  await page.reload();
  await expect(verdict).toBeVisible();

  // Depuis une candidature, il reste à choisir l'autre.
  await page.getByRole('link', { name: 'Ingénieur logiciel junior' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Phare Énergie');
  await page.getByRole('link', { name: 'Comparer', exact: true }).click();
  await expect(page.getByText(/^Choisissez l'autre annonce/)).toBeVisible();
  await page.getByLabel('Seconde annonce').selectOption({ label: 'Marée Haute, Développeur Go' });
  await expect(row(page, 'Télétravail').getByRole('cell')).toHaveText([
    'Sur site',
    'Télétravail complet',
  ]);
});

test('on a phone, both values stay face to face', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await loginAsDemo(page);
  await compareFromTheList(page, 'Océane Logistique', 'Phare Énergie');

  const cells = row(page, 'Télétravail').getByRole('cell');
  await expect(cells).toHaveCount(2);
  const [left, right] = await Promise.all([cells.nth(0).boundingBox(), cells.nth(1).boundingBox()]);
  expect(left?.y).toBe(right?.y);
  expect(right?.x).toBeGreaterThan(left?.x ?? 0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBe(0);
});
