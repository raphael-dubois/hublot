/**
 * Remplir une candidature en collant l'annonce, contre l'API simulée : lecture
 * sans clic, relecture, doublon signalé, puis enregistrement. Et sans clé
 * Gemini, le formulaire à la main.
 */
import { expect, type Page, test } from '@playwright/test';

const OFFER = `Développeuse backend Rust (H/F)

Entreprise : Océane Logistique SAS
Lieu : Lyon 7e
Contrat : CDI
Salaire : 40-44 k€

Vous concevez nos API de suivi de flotte. Deux jours de télétravail par semaine.`;

async function loginAsDemo(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Adresse e-mail').fill('alex@example.com');
  await page.getByLabel('Mot de passe', { exact: true }).fill('hublot-demo');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(/\/app$/);
}

/** Ouvre le panneau et colle un texte, comme après un vrai « Copier ». */
async function openAndPaste(page: Page, text: string) {
  await page.getByRole('button', { name: 'Ajouter une candidature' }).first().click();
  const drawer = page.getByRole('dialog', { name: 'Nouvelle candidature' });
  await expect(drawer.getByLabel("Texte de l'offre")).toBeFocused();
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate((copied) => navigator.clipboard.writeText(copied), text);
  await page.keyboard.press('ControlOrMeta+V');
  return drawer;
}

test('a pasted offer fills the application, and a duplicate is pointed out', async ({ page }) => {
  await loginAsDemo(page);
  await page.goto('/app/applications');
  const drawer = await openAndPaste(page, OFFER);

  await expect(drawer.getByText("Hublot AI lit l'annonce…")).toBeVisible();
  await expect(
    drawer.getByText("6 champs remplis. Relisez-les avant d'enregistrer."),
  ).toBeVisible();
  await expect(drawer.getByLabel(/^Entreprise/)).toHaveValue('Océane Logistique SAS');
  await expect(drawer.getByLabel(/^Intitulé du poste/)).toHaveValue('Développeuse backend Rust');
  await expect(drawer.getByLabel('Type de contrat')).toHaveValue('cdi');
  await expect(drawer.getByLabel('Télétravail')).toHaveValue('hybrid');
  await expect(drawer.getByLabel('Salaire')).toHaveValue('40-44 k€');

  // Le compte de démonstration suit déjà ce poste, sous une autre écriture.
  await expect(drawer.getByText('Vous suivez peut-être déjà cette offre.')).toBeVisible();
  await expect(
    drawer.getByRole('link', { name: 'Développeur backend Rust, Océane Logistique' }),
  ).toBeVisible();

  // Rien n'empêche d'enregistrer, une fois les valeurs relues.
  await drawer.getByLabel(/^Intitulé du poste/).fill('Développeuse Rust, équipe flotte');
  await drawer.getByRole('button', { name: 'Ajouter la candidature' }).click();
  await expect(page.getByRole('status').getByText('Candidature ajoutée.')).toBeVisible();
  await page.getByRole('link', { name: 'Océane Logistique SAS' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Océane Logistique SAS');
  await expect(page.getByText('Vous concevez nos API de suivi de flotte.')).toBeVisible();
});

test('without a Gemini key, the application is filled by hand', async ({ page }) => {
  await loginAsDemo(page);
  // Un serveur sans mode démo : cette personne n'a pas encore de clé. Le réglage
  // change entre deux pages : une lecture automatique en cours sur la première
  // réécrirait sinon l'ancien état.
  await page.addInitScript(() => {
    const key = 'hublot.mock-db.v1';
    const saved = sessionStorage.getItem(key);
    if (!saved) return;
    const state = JSON.parse(saved) as { settings: { mockMode: boolean } };
    state.settings.mockMode = false;
    sessionStorage.setItem(key, JSON.stringify(state));
  });
  await page.goto('/app/applications?new=1');

  const drawer = page.getByRole('dialog', { name: 'Nouvelle candidature' });
  await drawer.getByLabel(/^Entreprise/).fill('Studio Nacre');
  await drawer.getByLabel(/^Intitulé du poste/).fill('Chargée de communication');
  await drawer.getByLabel("Lien de l'offre").fill('https://fr.indeed.com/viewjob?jk=42');
  await expect(drawer.getByLabel('Source')).toHaveValue('indeed');
  await drawer.getByLabel("Texte de l'offre").fill(OFFER);
  await expect(drawer.getByRole('link', { name: 'Ajouter ma clé Gemini' })).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Remplir le formulaire' })).toHaveCount(0);
  await drawer.getByRole('button', { name: 'Ajouter la candidature' }).click();
  await expect(page.getByRole('link', { name: 'Studio Nacre' })).toBeVisible();
});
