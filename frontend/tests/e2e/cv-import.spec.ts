/**
 * Import d'un CV, contre l'API simulée : à l'inscription, il évite de tout
 * ressaisir ; dans les paramètres, il complète le profil sans rien remplacer.
 */
import { expect, test } from '@playwright/test';

const CV = {
  name: 'cv.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.7\n% un CV\n%%EOF'),
};

test('a new person starts from a CV and only reviews it', async ({ page }) => {
  const title = page.getByRole('heading', { level: 1 });
  const next = page.getByRole('button', { name: 'Continuer' });
  await page.goto('/register');
  await page.getByLabel('Prénom et nom').fill('Camille Durand');
  await page.getByLabel('Adresse e-mail').fill('camille.cv@example.com');
  await page.getByLabel('Mot de passe', { exact: true }).fill('mot-de-passe-solide');
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(title).toHaveText('Bienvenue sur Hublot.');
  await next.click();
  await expect(title).toHaveText('Ajoutez votre clé Gemini.');
  await next.click();
  await expect(title).toHaveText("D'où partez-vous ?");

  // Au clavier : le bouton ouvre le sélecteur de fichiers.
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choisir mon CV' }).press('Enter');
  await (await chooser).setFiles(CV);
  await expect(page.getByText(/Lecture de votre CV/)).toBeVisible();
  await expect(next).toBeDisabled();
  await expect(
    page.getByText('3 expériences, 2 formations, 8 compétences et 4 autres informations ajoutées.'),
  ).toBeVisible();

  // Une correction, puis un rechargement : le brouillon garde le tout.
  const jobs = page.getByLabel('Intitulé');
  await jobs.first().fill('Développeuse backend en alternance');
  await page.reload();
  await expect(jobs).toHaveCount(3);
  await expect(jobs.first()).toHaveValue('Développeuse backend en alternance');
  await next.click();

  await expect(title).toHaveText('Quel est votre cap ?');
  await expect(page.getByLabel(/Poste visé/)).toHaveValue('Développeur backend');
  await next.click();
  await expect(page.getByText(/Assistance informatique chez Médiathèque de Bron/)).toBeVisible();
  await page.getByRole('button', { name: 'Ouvrir mon tableau de bord' }).click();
  await expect(page.getByText('Votre cap : développeur backend, Lyon.')).toBeVisible();
});

test('a dropped CV completes the profile, and is saved only on request', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Adresse e-mail').fill('alex@example.com');
  await page.getByLabel('Mot de passe', { exact: true }).fill('hublot-demo');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(/\/app$/);
  await page.goto('/app/settings?section=profile');
  const profile = page.getByRole('form', { name: 'Profil' });
  const jobs = profile.getByLabel('Intitulé');
  await expect(jobs).toHaveCount(1);

  const dataTransfer = await page.evaluateHandle(() => {
    const files = new DataTransfer();
    files.items.add(new File(['%PDF-1.7'], 'cv.pdf', { type: 'application/pdf' }));
    return files;
  });
  // Lâché à côté de la zone, le PDF ne s'ouvre pas à la place de Hublot.
  const opened = await page.evaluate(
    (data) =>
      document.body.dispatchEvent(
        new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }),
      ),
    dataTransfer,
  );
  expect(opened).toBe(false);

  const panel = profile.getByRole('region', { name: 'Partez de votre CV' });
  await panel.dispatchEvent('dragover', { dataTransfer });
  await panel.dispatchEvent('drop', { dataTransfer });
  const added = panel.getByText('2 expériences, 1 formation et 3 compétences ajoutées.');
  await expect(added).toBeVisible();
  await expect(jobs).toHaveCount(3);
  // Ce que le profil disait déjà n'a pas bougé.
  await expect(jobs.first()).toHaveValue('Développeur stagiaire');
  await expect(profile.getByLabel(/En quelques mots/)).toHaveValue(/^Passionné par/);

  // Sans enregistrer, il n'en reste rien.
  await page.reload();
  await expect(jobs).toHaveCount(1);

  await page.locator('input[type="file"]').setInputFiles(CV);
  await expect(added).toBeVisible();
  await profile.getByRole('button', { name: 'Enregistrer le profil' }).click();
  await expect(page.getByRole('status').getByText('Profil enregistré.')).toBeVisible();
  await page.reload();
  await expect(jobs).toHaveCount(3);
});
