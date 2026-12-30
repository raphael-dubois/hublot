/**
 * Paramètres et compte contre le vrai backend : profil (règles de l'API
 * vérifiées avant l'envoi), nom affiché, mot de passe, export RGPD et
 * suppression du compte.
 */
import { readFile } from 'node:fs/promises';
import { api, expect, registerAndOnboard, test, uniqueEmail } from './helpers';

test('the profile is saved, and the API rules are checked before sending', async ({ page }) => {
  await registerAndOnboard(page);
  await page.goto('/app/settings?section=profile');
  const profile = page.getByRole('form', { name: 'Profil' });
  await profile.getByLabel('Poste visé (facultatif)').fill('Data analyst');
  await profile.getByLabel('Localisation (facultatif)').fill('Lille');
  await profile.getByRole('radio', { name: /Anglais/ }).check();

  // Une année hors de 1950-2100 est refusée par le formulaire, comme par l'API.
  await profile.getByRole('button', { name: 'Ajouter une formation' }).click();
  await profile.getByLabel('Diplôme').fill('Master informatique');
  await profile.getByLabel('Établissement').fill('Université de Lille');
  await profile.getByLabel('Année de fin').fill('1949');
  let sent = false;
  page.on('request', (request) => {
    if (request.method() === 'PUT' && request.url().endsWith('/api/profile')) sent = true;
  });
  await profile.getByRole('button', { name: 'Enregistrer le profil' }).click();
  await expect(profile.getByText('Année entre 1950 et 2100.')).toBeVisible();
  expect(sent).toBe(false);

  // Le début est facultatif, et ne vient jamais après la fin.
  await profile.getByLabel('Année de début').fill('2021');
  await profile.getByLabel('Année de fin').fill('2020');
  const reversed = profile.getByText("L'année de fin ne peut pas précéder l'année de début.");
  await expect(reversed).toBeVisible();
  await profile.getByLabel('Année de début').fill('2018');
  await expect(reversed).toBeHidden();
  const saved = page.waitForResponse(
    (r) => r.request().method() === 'PUT' && r.url().endsWith('/api/profile'),
  );
  await profile.getByRole('button', { name: 'Enregistrer le profil' }).click();
  expect((await saved).status()).toBe(200);
  expect(await api(page, 'get', '/api/profile')).toMatchObject({
    target_role: 'Data analyst',
    location: 'Lille',
    interview_language: 'en',
    education: [
      {
        degree: 'Master informatique',
        school: 'Université de Lille',
        start_year: 2018,
        year: 2020,
      },
    ],
  });

  // PATCH /api/account.
  const nameForm = page.getByRole('form', { name: 'Votre nom' });
  await nameForm.getByLabel('Prénom et nom').fill('Lou Bernard-Petit');
  await nameForm.getByRole('button', { name: 'Enregistrer le nom' }).click();
  await expect
    .poll(
      async () => (await api<{ display_name: string }>(page, 'get', '/api/auth/me')).display_name,
    )
    .toBe('Lou Bernard-Petit');
});

test('the password is changed, the data exported and the account deleted', async ({ page }) => {
  const email = uniqueEmail('sasha');
  await registerAndOnboard(page, { name: 'Sasha Morel', email, password: 'ancien-mot-de-passe' });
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

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Télécharger mes données' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('hublot-export.json');
  const exported = await readFile(await download.path(), 'utf8');
  expect((JSON.parse(exported) as { user: { email: string } }).user.email).toBe(email);
  expect(exported).not.toContain('nouveau-mot-de-passe');

  await page.getByRole('button', { name: 'Supprimer mon compte' }).click();
  const dialog = page.getByRole('dialog', { name: 'Supprimer définitivement votre compte ?' });
  await dialog.getByLabel('Confirmation').fill('SUPPRIMER');
  await dialog.getByRole('button', { name: 'Supprimer mon compte' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByText('Compte supprimé. Toutes vos données ont été effacées.'),
  ).toBeVisible();

  await page.goto('/login');
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByLabel('Mot de passe', { exact: true }).fill('nouveau-mot-de-passe');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByText('Adresse e-mail ou mot de passe incorrect.')).toBeVisible();
});

test('the dashboard shows real follow-ups, upcoming interviews and counters', async ({ page }) => {
  await registerAndOnboard(page);
  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  await api(page, 'post', '/api/applications', {
    company: 'Gammaflux',
    job_title: 'Chef de projet',
    status: 'applied',
    applied_at: today,
    follow_up_at: today,
  });
  await api(page, 'post', '/api/real-interviews', {
    company: 'Deltaworks',
    date: tomorrow,
    kind: 'hr',
  });
  await api(page, 'post', '/api/stories', {
    title: 'Refonte du site',
    situation: 'Le site vieillissait.',
    task: 'Le refaire en trois mois.',
    action: "J'ai mené la refonte.",
    result: 'Deux fois plus de contacts.',
  });
  await api(page, 'post', '/api/notes', {
    title: 'Point hebdo',
    content: 'RAS',
    kind: 'work_journal',
  });

  await page.goto('/app');
  await expect(page.getByText('Gammaflux').first()).toBeVisible();
  await expect(page.getByText('Deltaworks').first()).toBeVisible();
  expect(await api(page, 'get', '/api/dashboard')).toMatchObject({
    stories_count: 1,
    notes_this_week: 1,
  });
});
