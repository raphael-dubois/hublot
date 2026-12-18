/**
 * Compte et données personnelles (API simulée) : connexion LinkedIn simulée,
 * erreurs LinkedIn, mot de passe, apparence, export JSON et suppression du
 * compte.
 */
import { readFile } from 'node:fs/promises';
import { expect, type Page, test } from '@playwright/test';
import { captureForReadme } from './helpers';

async function register(page: Page, email: string) {
  await page.goto('/register');
  await page.getByLabel('Prénom et nom').fill('Sasha Morel');
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByLabel('Mot de passe', { exact: true }).fill('ancien-mot-de-passe');
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  for (let step = 0; step < 4; step += 1)
    await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: 'Ouvrir mon tableau de bord' }).click();
  await expect(page).toHaveURL(/\/app$/);
}

test('LinkedIn is hidden unless the server enables it', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Bon retour.' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Continuer avec LinkedIn' })).toHaveCount(0);
});

test('a first LinkedIn login leads to the onboarding with the name filled in', async ({ page }) => {
  await page.addInitScript(() => sessionStorage.setItem('hublot.mock-linkedin', 'true'));
  await page.goto('/login');

  const linkedin = page.getByRole('link', { name: 'Continuer avec LinkedIn' });
  await expect(linkedin).toHaveAttribute('href', '/api/auth/linkedin/start?mode=login');
  await linkedin.click();

  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByLabel('Prénom et nom')).toHaveValue('Camille Leroy');
});

test('the dark theme chosen in the settings is kept from the very first paint', async ({
  page,
}) => {
  await register(page, `theme-${Date.now()}@example.com`);
  await page.goto('/app/settings?section=appearance');
  const theme = page.getByRole('group', { name: 'Thème' });
  await expect(theme.getByRole('radio', { name: 'Automatique' })).toBeChecked();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  await theme.getByRole('radio', { name: 'Sombre' }).check();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  // Au rechargement, `theme-init.js` pose le sombre avant que React ne démarre.
  await page.route('**/src/main.tsx', (route) => route.abort());
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('a LinkedIn error is explained', async ({ page }) => {
  await page.goto('/auth/linkedin/done?status=error&code=LINKEDIN_ALREADY_LINKED');
  await expect(page.getByText(/déjà lié à un autre compte Hublot/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Revenir à la connexion' })).toBeVisible();
});

test('the password is changed, the data exported and the account deleted', async ({ page }) => {
  await register(page, 'sasha.morel@example.com');
  await page.goto('/app/settings?section=account');

  const password = page.getByRole('form', { name: 'Mot de passe' });
  await password.getByLabel('Mot de passe actuel').fill('pas-le-bon-mot-de-passe');
  await password.getByLabel('Nouveau mot de passe', { exact: true }).fill('nouveau-mot-de-passe');
  await password.getByLabel('Confirmez le nouveau mot de passe').fill('nouveau-mot-de-passe');
  await password.getByRole('button', { name: 'Modifier le mot de passe' }).click();
  await expect(password.getByText('Le mot de passe actuel est incorrect.')).toBeVisible();
  await expect(page).toHaveURL(/\/app\/settings/);

  await password.getByLabel('Mot de passe actuel').fill('ancien-mot-de-passe');
  await password.getByRole('button', { name: 'Modifier le mot de passe' }).click();
  await expect(page.getByRole('status').getByText('Mot de passe modifié.')).toBeVisible();

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('heading', { name: 'Compte', level: 2 }).scrollIntoViewIfNeeded();
  await captureForReadme(page, 'screenshot-settings.png');

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Télécharger mes données' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('hublot-export.json');
  const exported = JSON.parse(await readFile(await download.path(), 'utf8')) as {
    user: { email: string };
  };
  expect(exported.user.email).toBe('sasha.morel@example.com');
  expect(JSON.stringify(exported)).not.toContain('nouveau-mot-de-passe');

  await page.getByRole('button', { name: 'Supprimer mon compte' }).click();
  const dialog = page.getByRole('dialog', { name: 'Supprimer définitivement votre compte ?' });
  const confirm = dialog.getByRole('button', { name: 'Supprimer mon compte' });
  await expect(confirm).toBeDisabled();
  // Centré à l'écran, pas collé en haut à gauche par la remise à zéro des marges.
  const box = await dialog.boundingBox();
  const viewport = page.viewportSize();
  if (!box || !viewport) throw new Error("Le dialogue ou la fenêtre n'a pas de dimensions.");
  expect(box.x + box.width / 2).toBeCloseTo(viewport.width / 2, 0);
  expect(box.y + box.height / 2).toBeCloseTo(viewport.height / 2, 0);
  await dialog.getByLabel('Confirmation').fill('SUPPRIMER');
  await confirm.click();

  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByText('Compte supprimé. Toutes vos données ont été effacées.'),
  ).toBeVisible();

  await page.goto('/login');
  await page.getByLabel('Adresse e-mail').fill('sasha.morel@example.com');
  await page.getByLabel('Mot de passe', { exact: true }).fill('nouveau-mot-de-passe');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByText('Adresse e-mail ou mot de passe incorrect.')).toBeVisible();
});
