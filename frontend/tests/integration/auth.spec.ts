/**
 * Accueil, inscription, onboarding, connexion et sessions, contre le vrai
 * backend : cookie `hublot_session`, erreurs 401 et 409, redirections.
 */
import { api, expect, PASSWORD, registerAndOnboard, test, uniqueEmail } from './helpers';

test('the landing page leads to registration', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Toutes vos opportunités, une seule fenêtre.',
  );
  await page.getByRole('main').getByRole('link', { name: 'Créer mon compte' }).first().click();
  await expect(page).toHaveURL(/\/register$/);
});

test('private pages redirect to login and keep the requested page', async ({ page }) => {
  await page.goto('/app/journal');
  await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fjournal$/);
});

test('registration and onboarding lead to a personalised dashboard', async ({ page }) => {
  await page.goto('/register');
  await page.getByLabel('Prénom et nom').fill('Camille Durand');
  await page.getByLabel('Adresse e-mail').fill(uniqueEmail('camille'));
  await page.getByLabel('Mot de passe', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Créer mon compte' }).click();

  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bienvenue sur Hublot.');
  await page.getByLabel(/En recherche d'emploi/).check();
  await page.getByRole('button', { name: 'Continuer' }).click();

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ajoutez votre clé Gemini.');
  await page.getByRole('button', { name: 'Continuer' }).click();

  await expect(page.getByRole('heading', { level: 1 })).toHaveText("D'où partez-vous ?");
  const skills = page.getByLabel('Compétences');
  await skills.fill('Rédaction');
  await skills.press('Enter');
  await page.getByRole('button', { name: 'Continuer' }).click();

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Quel est votre cap ?');
  await page.getByLabel('CDI', { exact: true }).check();
  await page.getByLabel(/Poste visé/).fill('Chargée de communication');
  await page.getByLabel(/Localisation/).fill('Nantes');
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: 'Ouvrir mon tableau de bord' }).click();

  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Bon(jour|soir) Camille\.$/);
  await expect(
    page.getByText('Votre cap : chargée de communication en CDI, Nantes.'),
  ).toBeVisible();

  // Le backend a bien enregistré le profil et la fin de l'onboarding.
  const profile = await api<{ target_role: string; skills: string[] }>(page, 'get', '/api/profile');
  expect(profile).toMatchObject({ target_role: 'Chargée de communication', skills: ['Rédaction'] });
  const me = await api<{ onboarding_completed: boolean }>(page, 'get', '/api/auth/me');
  expect(me.onboarding_completed).toBe(true);
});

test('an e-mail already used and a wrong password are explained', async ({ page }) => {
  const { email } = await registerAndOnboard(page);
  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(page).not.toHaveURL(/\/app/);

  // 409 CONFLICT : le message du backend s'affiche sur le formulaire.
  await page.goto('/register');
  await page.getByLabel('Prénom et nom').fill('Un autre');
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByLabel('Mot de passe', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page.getByText('Un compte existe déjà avec cette adresse e-mail.')).toBeVisible();

  // 401 UNAUTHENTICATED sur la connexion : message affiché, pas de redirection.
  await page.goto('/login');
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByLabel('Mot de passe', { exact: true }).fill('pas-le-bon-mot-de-passe');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByText('Adresse e-mail ou mot de passe incorrect.')).toBeVisible();

  await page.getByLabel('Mot de passe', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(/\/app$/);
});

test('logging out ends the session, and an expired session sends back to login', async ({
  page,
}) => {
  await registerAndOnboard(page);
  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(page).not.toHaveURL(/\/app/);
  expect((await page.request.get('/api/auth/me')).status()).toBe(401);

  // Session fermée côté serveur pendant l'usage : le prochain appel reçoit 401
  // et le frontend renvoie vers la connexion.
  await registerAndOnboard(page);
  await page.goto('/app/journal');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Journal de bord');
  // Plus aucun appel en route (notes, réglages, annonces à lire) : le prochain
  // viendra du clic.
  await page.waitForLoadState('networkidle');
  expect((await page.request.post('/api/auth/logout')).status()).toBe(204);
  await page.getByRole('button', { name: 'Écrire ma première note' }).click();
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole('heading', { name: 'Bon retour.' })).toBeVisible();
});
