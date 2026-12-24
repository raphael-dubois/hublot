/**
 * Coller une annonce contre le vrai backend : `POST /applications/extract` (mode
 * démo) remplit le formulaire, la personne enregistre, puis
 * `GET /applications/similar` reconnaît la même offre écrite autrement.
 */
import { api, expect, registerAndOnboard, test } from './helpers';

const OFFER = `Développeur backend Rust (H/F)

Entreprise : Atelier Nacre SAS
Lieu : Nantes
Contrat : CDI
Salaire : 38-42 k€

Deux jours de télétravail par semaine.`;

interface Application {
  id: string;
  company: string;
  offer_text: string | null;
}

test('a pasted offer is read by the API, saved, then recognised', async ({ page }) => {
  await registerAndOnboard(page);
  await page.goto('/app/applications');
  await page.getByRole('button', { name: 'Ajouter une candidature' }).first().click();
  const drawer = page.getByRole('dialog', { name: 'Nouvelle candidature' });
  await expect(drawer.getByLabel("Texte de l'offre")).toBeFocused();

  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate((copied) => navigator.clipboard.writeText(copied), OFFER);
  const reading = page.waitForResponse('**/api/applications/extract');
  await page.keyboard.press('ControlOrMeta+V');
  expect((await reading).status()).toBe(200);
  await expect(
    drawer.getByText("6 champs remplis. Relisez-les avant d'enregistrer."),
  ).toBeVisible();

  // Rien n'est enregistré avant que la personne ne le demande.
  const before = await api<{ total: number }>(page, 'get', '/api/applications');
  expect(before.total).toBe(0);
  await drawer
    .getByLabel("Lien de l'offre")
    .fill('https://www.linkedin.com/jobs/view/42/?trackingId=abc');
  await drawer.getByRole('button', { name: 'Ajouter la candidature' }).click();
  await expect(page.getByRole('status').getByText('Candidature ajoutée.')).toBeVisible();

  const { items } = await api<{ items: Application[] }>(page, 'get', '/api/applications');
  expect(items).toHaveLength(1);
  const saved = await api<Application>(page, 'get', `/api/applications/${items[0]?.id}`);
  expect(saved).toMatchObject({
    company: 'Atelier Nacre SAS',
    job_title: 'Développeur backend Rust',
    contract_type: 'cdi',
    location: 'Nantes',
    remote_policy: 'hybrid',
    salary: '38-42 k€',
    source: 'linkedin',
    offer_text: OFFER,
  });

  // La même offre, vue ailleurs : le lien mène à la candidature déjà suivie.
  await page.getByRole('button', { name: 'Ajouter une candidature' }).first().click();
  await drawer.getByLabel(/^Entreprise/).fill('ATELIER NACRE');
  await drawer.getByLabel(/^Intitulé du poste/).fill('Développeuse back-end');
  await expect(drawer.getByText('Vous suivez peut-être déjà cette offre.')).toBeVisible();
  await drawer.getByRole('link', { name: 'Développeur backend Rust, Atelier Nacre SAS' }).click();
  await expect(page).toHaveURL(new RegExp(`/app/applications/${saved.id}$`));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Atelier Nacre SAS');
});
