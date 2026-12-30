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
  await expect(page.getByText('Hublot AI lit une annonce')).toHaveCount(0);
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

test('captures the skills to work on', async ({ page }) => {
  await loginAsDemo(page);
  await page.goto('/app/skills');
  await expect(page.getByRole('heading', { name: /À travailler d'abord/ })).toBeVisible();

  await captureForReadme(page, 'screenshot-skills.png');
});

test('captures the job offers', async ({ page }) => {
  await loginAsDemo(page);
  await page.goto('/app/offers');
  await page.getByRole('button', { name: 'Chercher', exact: true }).click();
  // Deux recherches de plus : la page montre comment passer de l'une à l'autre.
  for (const job of ['Data engineer', 'Administrateur systèmes']) {
    await page.getByRole('link', { name: 'Ajouter une recherche' }).click();
    await page.getByLabel('Poste').fill(job);
    await page.getByRole('button', { name: 'Chercher', exact: true }).click();
    await expect(page.getByRole('button', { name: `Modifier « ${job} »` })).toBeVisible();
  }
  await page.getByRole('link', { name: /^Développeur backend/ }).click();
  await expect(page.getByRole('heading', { name: 'Vos missions' })).toBeVisible();
  await page.mouse.move(0, 0);
  await captureForReadme(page, 'screenshot-offers.png');
});

test('captures the comparison of two offers', async ({ page }) => {
  await loginAsDemo(page);
  await page.goto('/app/applications?view=list');
  for (const company of ['Océane Logistique', 'Phare Énergie'])
    await page.getByRole('checkbox', { name: `Comparer ${company}` }).check({ force: true });
  await page
    .getByRole('group', { name: 'Comparaison' })
    .getByRole('link', { name: 'Comparer' })
    .click();
  await expect(page.getByText(/^Océane Logistique se détache/)).toBeVisible();

  await captureForReadme(page, 'screenshot-comparison.png');
});
