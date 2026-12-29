/**
 * Où chercher, contre l'API simulée. Une commune se complète au clavier, sa distance
 * décide des offres montrées, et une région reste un texte. Au téléphone, au doigt.
 */
import { expect, type Page, test } from '@playwright/test';

async function openOffers(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/login');
  await page.getByLabel('Adresse e-mail').fill('alex@example.com');
  await page.getByLabel('Mot de passe', { exact: true }).fill('hublot-demo');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(/\/app$/);
  await page.goto('/app/offers');
}

const place = (page: Page) => page.getByRole('combobox', { name: 'Lieu' });
const towns = (page: Page) => page.getByRole('listbox', { name: 'Communes' }).getByRole('option');
const distance = (page: Page) => page.getByRole('combobox', { name: /^Distance/ });
const search = (page: Page) => page.getByRole('button', { name: 'Chercher' }).click();
const edit = (page: Page) => page.getByRole('button', { name: /^Modifier/ }).click();
const save = (page: Page) => page.getByRole('button', { name: 'Enregistrer' }).click();

test('a town is completed, and its distance decides which offers are shown', async ({ page }) => {
  await openOffers(page);
  // La ville du profil est reconnue toute seule.
  await expect(distance(page)).toHaveValue('30');

  await place(page).fill('renn');
  await expect(towns(page)).toHaveText(['Rennes35000 à 35700, Ille-et-Vilaine']);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(place(page)).toHaveValue('Rennes');
  await expect(page.getByText('Ille-et-Vilaine', { exact: true })).toBeVisible();
  // Tab mène du lieu à sa distance.
  await page.keyboard.press('Tab');
  await expect(distance(page)).toBeFocused();

  await place(page).fill('Lyon');
  await search(page);
  await expect(
    page.getByText("5 offres répondent à votre recherche, 1 s'en approche."),
  ).toBeVisible();
  await edit(page);
  await distance(page).selectOption('10');
  await save(page);
  await expect(
    page.getByText("2 offres répondent à votre recherche, 1 s'en approche."),
  ).toBeVisible();
  await expect(page.getByText(/^Groupe Septentrion, Villeurbanne, à \d km$/)).toBeVisible();
  await expect(page.getByText('Studio Marée')).toHaveCount(0);

  await edit(page);
  await place(page).fill('Bretagne');
  await page.keyboard.press('Tab');
  await expect(page.getByText('texte libre')).toBeVisible();
  await expect(distance(page)).toHaveCount(0);
  await save(page);
  await expect(page.getByRole('link', { name: 'Développeur backend, Bretagne' })).toBeVisible();
});

test('a whole field is searched when the words name one', async ({ page }) => {
  await openOffers(page);
  await page.getByLabel('Poste').fill('Compta');
  await search(page);
  await expect(page.getByText('Tout le domaine « comptabilité »')).toBeVisible();
  await expect(page.getByText('5 offres répondent à votre recherche.')).toBeVisible();
});

test.describe('on a phone', () => {
  test.use({ hasTouch: true, viewport: { width: 360, height: 740 } });

  test('a finger is enough, and nothing overflows', async ({ page }) => {
    await openOffers(page);
    await place(page).fill('saint');
    await towns(page).filter({ hasText: 'Saint-Étienne' }).tap();
    await expect(place(page)).toHaveValue('Saint-Étienne');
    await expect(place(page)).toBeFocused();
    await distance(page).selectOption({ label: 'Dans la ville' });

    const box = await distance(page).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow).toBe(0);
    await search(page);
    await expect(
      page.getByRole('button', { name: 'Mes recherches : Développeur backend, Saint-Étienne' }),
    ).toBeVisible();
  });
});
