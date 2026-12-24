/**
 * Candidatures contre le vrai backend : création, kanban, filtres et tri
 * appliqués par l'API, analyse d'offre (mode démo), statut, entretien réel
 * déclaré depuis la fiche, suppression et page introuvable.
 */
import { api, expect, registerAndOnboard, test } from './helpers';

interface Application {
  id: string;
  status: string;
  applied_at: string | null;
  follow_up_at: string | null;
}

interface RealInterview {
  id: string;
  application_id: string | null;
  company: string;
}

test('an application is created, then moved with the status menu and by drag and drop', async ({
  page,
}) => {
  await registerAndOnboard(page);
  await page
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: 'Candidatures' })
    .click();

  await expect(page.getByText('Ajoutez votre première candidature.')).toBeVisible();
  await page.getByRole('button', { name: 'Ajouter une candidature' }).first().click();
  const drawer = page.getByRole('dialog', { name: 'Nouvelle candidature' });
  await drawer.getByLabel(/Entreprise/).fill('Studio Nacre');
  await drawer.getByLabel(/Intitulé du poste/).fill('Chargée de communication');
  await drawer.getByRole('button', { name: 'Ajouter la candidature' }).click();
  await expect(page.getByRole('status').getByText('Candidature ajoutée.')).toBeVisible();

  const column = (title: string) =>
    page.locator('section', { has: page.getByRole('heading', { name: title }) });
  await expect(column('À postuler').getByRole('link', { name: 'Studio Nacre' })).toBeVisible();

  await page.getByLabel('Statut de la candidature Studio Nacre').selectOption('applied');
  await expect(column('Envoyées').getByRole('link', { name: 'Studio Nacre' })).toBeVisible();
  await expect(column('Envoyées').getByText('Relance la semaine prochaine')).toBeVisible();

  await column('Envoyées')
    .getByRole('listitem')
    .filter({ hasText: 'Studio Nacre' })
    .dragTo(column('En entretien'));
  await expect(column('En entretien').getByRole('link', { name: 'Studio Nacre' })).toBeVisible();

  // Le backend a enregistré le statut et les dates calculées par le front.
  const { items } = await api<{ items: Application[] }>(page, 'get', '/api/applications');
  expect(items).toHaveLength(1);
  expect(items[0]?.status).toBe('interview');
  expect(items[0]?.applied_at).not.toBeNull();
});

test('applications are filtered by the API, analysed, updated, linked and deleted', async ({
  page,
}) => {
  await registerAndOnboard(page);
  const acme = await api<Application>(page, 'post', '/api/applications', {
    company: 'Acme',
    job_title: 'Développeur Rust',
    contract_type: 'cdi',
    offer_text: 'Nous cherchons un développeur Rust pour nos API PostgreSQL.',
  });
  await api(page, 'post', '/api/applications', {
    company: 'Betacorp',
    job_title: 'Data analyst',
    contract_type: 'cdd',
  });

  // Recherche et type de contrat : `?q=` et `?contract_type=` filtrés par l'API
  // (tous les filtres : `application-filters.spec.ts`).
  await page.goto('/app/applications');
  await expect(page.getByRole('link', { name: 'Betacorp' })).toBeVisible();
  const search = page.waitForResponse(
    (r) => r.url().includes('/api/applications?') && r.url().includes('q=Acme'),
  );
  await page.getByRole('searchbox', { name: 'Rechercher une candidature' }).fill('Acme');
  await search;
  await expect(page.getByRole('link', { name: 'Betacorp' })).toHaveCount(0);
  await page.getByRole('searchbox', { name: 'Rechercher une candidature' }).fill('');
  await page.getByRole('button', { name: 'Filtres', exact: true }).click();
  await page.getByRole('checkbox', { name: 'CDD 1' }).check();
  await expect(page.getByRole('link', { name: 'Acme' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Betacorp' })).toBeVisible();
  await page.getByRole('button', { name: 'Retirer le filtre CDD' }).click();

  // Vue liste : `?sort=` envoyé à l'API.
  await page.getByRole('radio', { name: 'Liste' }).check();
  const sorted = page.waitForResponse(
    (r) => r.url().includes('/api/applications?') && r.url().includes('sort=company_asc'),
  );
  await page.getByRole('combobox', { name: 'Trier par' }).selectOption('company_asc');
  expect((await sorted).status()).toBe(200);
  await expect(page.getByRole('link', { name: 'Acme' })).toBeVisible();

  // Analyse d'offre (POST /analyze, mode démo IA), faite sans un clic…
  await page.goto(`/app/applications/${acme.id}`);
  await expect(page.getByRole('img', { name: /Compatibilité : \d+ sur 100/ })).toBeVisible();
  await expect(page.getByText('Questions probables', { exact: true }).first()).toBeVisible();
  // …et que l'on peut toujours relancer.
  const again = page.waitForResponse((r) => r.url().endsWith('/analyze'));
  await page.getByRole('button', { name: "Relancer l'analyse" }).click();
  expect((await again).status()).toBe(200);
  await expect(page.getByRole('button', { name: "Relancer l'analyse" })).toBeVisible();

  // Statut depuis la fiche (PATCH), relu après rechargement.
  await page.getByRole('combobox', { name: 'Statut' }).selectOption('applied');
  await expect
    .poll(async () => (await api<Application>(page, 'get', `/api/applications/${acme.id}`)).status)
    .toBe('applied');
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Statut' })).toHaveValue('applied');

  // Entretien réel déclaré depuis la fiche, entreprise laissée vide : le
  // backend la reprend de la candidature.
  await page.getByRole('button', { name: 'Déclarer un entretien' }).click();
  const drawer = page.getByRole('dialog', { name: 'Déclarer un entretien' });
  await drawer.getByRole('spinbutton', { name: 'Tour' }).fill('2');
  await drawer.getByRole('combobox', { name: "Type d'entretien" }).selectOption('technical');
  await drawer.getByLabel('Questions posées').fill('Ownership et lifetimes en Rust.');
  await drawer.getByRole('radio', { name: '4 : Bien' }).check();
  await drawer.getByRole('button', { name: "Déclarer l'entretien" }).click();
  await expect(drawer).toHaveCount(0);
  const linked = await api<{ items: RealInterview[]; total: number }>(
    page,
    'get',
    `/api/real-interviews?application_id=${acme.id}`,
  );
  expect(linked.total).toBe(1);
  expect(linked.items[0]).toMatchObject({ application_id: acme.id, company: 'Acme' });

  // Suppression : la candidature disparaît, l'entretien reste, détaché.
  await page.getByRole('button', { name: 'Supprimer', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Supprimer cette candidature ?' })
    .getByRole('button', { name: 'Supprimer la candidature' })
    .click();
  await expect(page).toHaveURL(/\/app\/applications$/);
  await expect(page.getByRole('link', { name: 'Acme' })).toHaveCount(0);
  const kept = await api<RealInterview>(page, 'get', `/api/real-interviews/${linked.items[0]?.id}`);
  expect(kept).toMatchObject({ application_id: null, company: 'Acme' });
});

test('an unknown or malformed application id shows "not found"', async ({ page }) => {
  await registerAndOnboard(page);
  await page.goto('/app/applications/00000000-0000-4000-8000-000000000000');
  await expect(page.getByText('Cette candidature est introuvable.')).toBeVisible();
  await page.goto('/app/applications/pas-un-uuid');
  await expect(page.getByText('Cette candidature est introuvable.')).toBeVisible();
});
