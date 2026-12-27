/**
 * Où chercher, contre le vrai backend et ses communes : une petite ville complétée
 * pendant la frappe, des offres placées autour d'elle, et une commune reconnue sans
 * l'avoir choisie. Le serveur de cette suite ouvre la recherche à tous les comptes.
 */
import { expect, registerAndOnboard, test } from './helpers';

test('offers are searched around a town, and stay within the distance', async ({ page }) => {
  test.skip(Boolean(process.env.E2E_BASE_URL), 'needs the demo offers');
  await registerAndOnboard(page);
  await page.getByRole('link', { name: 'Offres', exact: true }).click();
  const place = page.getByRole('combobox', { name: 'Lieu' });
  const distance = page.getByRole('combobox', { name: /^Distance/ });

  await page.getByLabel('Poste').fill('Compta');
  await place.fill('35500');
  await page.getByRole('option', { name: /^Vitré/ }).click();
  await expect(page.getByText('Ille-et-Vilaine', { exact: true })).toBeVisible();
  await distance.selectOption('20');
  await page.getByRole('button', { name: 'Chercher', exact: true }).click();
  await expect(page.getByText('Tout le domaine « comptabilité »')).toBeVisible();
  await expect(page.getByText('Atelier Nova, Vitré')).toHaveCount(2);

  // Toutes les offres de la liste sont dans le rayon.
  const list = await page.getByRole('list', { name: 'Offres exactes' }).innerText();
  const distances = [...list.matchAll(/, à (\d+) km/g)].map(([, km]) => Number(km));
  expect(distances.length).toBeGreaterThan(0);
  expect(Math.max(...distances)).toBeLessThanOrEqual(20);

  // Gardée sur le serveur, avec sa commune et sa distance.
  await page.reload();
  await page.getByRole('button', { name: 'Modifier « Compta »' }).click();
  await expect(place).toHaveValue('Vitré');
  await expect(distance).toHaveValue('20');

  // Écrite en entier et validée aussitôt, une commune n'a pas besoin d'être choisie.
  await place.fill('st malo');
  await place.press('Enter');
  await expect(page.getByText('Atelier Nova, Saint-Malo').first()).toBeVisible();
});
