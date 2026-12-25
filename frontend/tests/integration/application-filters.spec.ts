/**
 * Filtres des candidatures contre le vrai backend : chaque critère compris par
 * l'API, nombres derrière chaque choix, filtre enregistré retrouvé après un
 * rechargement, liste chargée par pages et choix de deux candidatures à comparer.
 */
import { api, expect, registerAndOnboard, test } from './helpers';

/** Date seule, à `days` jours d'aujourd'hui. */
function day(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

test('filters combine, count, and come back under a name', async ({ page }) => {
  await registerAndOnboard(page);
  const add = (application: Record<string, unknown>) =>
    api<{ id: string }>(page, 'post', '/api/applications', application);
  const elan = await add({
    company: 'Élan Vert',
    job_title: 'Développeur backend',
    contract_type: 'cdi',
    remote_policy: 'hybrid',
    source: 'linkedin',
    status: 'applied',
    applied_at: day(-10),
    follow_up_at: day(-1),
    offer_text: 'Nos équipes utilisent Kubernetes et Docker au quotidien.',
  });
  await api(page, 'post', `/api/applications/${elan.id}/analyze`);
  await add({
    company: 'Zéphyr',
    job_title: 'Data engineer',
    contract_type: 'cdi',
    remote_policy: 'remote',
    source: 'referral',
    status: 'applied',
    applied_at: day(-2),
    follow_up_at: day(5),
  });
  await add({ company: 'Brume', job_title: 'Chargée de projet', contract_type: 'cdd' });

  await page.goto('/app/applications?view=list');
  const rows = page.getByRole('table').getByRole('link');
  await expect(rows).toHaveCount(3);

  // La recherche ignore les accents et lit l'annonce.
  await page.getByRole('searchbox', { name: 'Rechercher une candidature' }).fill('equipes elan');
  await expect(rows).toHaveText(['Élan Vert']);
  await page.getByRole('button', { name: 'Tout effacer' }).click();
  await expect(rows).toHaveCount(3);

  // Les choix d'une ligne s'ajoutent, les lignes se combinent, les nombres suivent.
  await page.getByRole('button', { name: 'Filtres' }).click();
  await page.getByRole('checkbox', { name: 'CDI 2' }).check();
  await expect(rows).toHaveText(['Zéphyr', 'Élan Vert']);
  await expect(page.getByRole('checkbox', { name: 'À postuler 0' })).toBeDisabled();
  await page.getByRole('radio', { name: 'À faire' }).check();
  await expect(rows).toHaveText(['Élan Vert']);
  await page.getByRole('radio', { name: 'Aucune' }).check();
  await expect(page.getByText('Aucune candidature ne correspond à ces filtres.')).toBeVisible();
  await page.getByRole('group', { name: 'Relance' }).getByRole('radio', { name: 'Toutes' }).check();
  await page.getByRole('checkbox', { name: 'Kubernetes 1' }).check();
  await expect(rows).toHaveText(['Élan Vert']);
  await expect(page.getByRole('button', { name: 'Retirer le filtre Kubernetes' })).toBeVisible();

  // Enregistré par l'API, retrouvé après un rechargement.
  await page.getByRole('button', { name: 'Enregistrer ces filtres' }).click();
  await page.getByLabel('Nom du filtre').fill('CDI avec Kubernetes');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await expect(page.getByRole('status').getByText('Filtre enregistré.')).toBeVisible();
  await page.goto('/app/applications');
  await expect(page.getByRole('link', { name: 'Brume' })).toBeVisible();
  await page.getByRole('button', { name: 'CDI avec Kubernetes' }).click();
  await expect(page).toHaveURL(/contract_type=cdi&skill=kubernetes$/);
  await expect(page.getByRole('link', { name: 'Brume' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Élan Vert' })).toBeVisible();

  // Le même nom, à la casse près, est refusé par l'API : on propose de le remplacer.
  await page.getByRole('button', { name: 'Retirer le filtre Kubernetes' }).click();
  await page.getByRole('button', { name: 'Enregistrer ces filtres' }).click();
  await page.getByLabel('Nom du filtre').fill('cdi avec kubernetes');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await page.getByRole('button', { name: 'Le remplacer' }).click();
  await expect
    .poll(async () => (await api<{ items: unknown[] }>(page, 'get', '/api/saved-filters')).items)
    .toMatchObject([{ name: 'cdi avec kubernetes', query: 'contract_type=cdi' }]);
});

test('a long list loads as it scrolls, and two applications are picked to compare', async ({
  page,
}) => {
  await registerAndOnboard(page);
  for (let i = 1; i <= 60; i += 1)
    await api(page, 'post', '/api/applications', {
      company: `Entreprise ${String(i).padStart(2, '0')}`,
      job_title: 'Poste',
    });

  await page.goto('/app/applications?view=list&sort=company_asc');
  const rows = page.getByRole('table').getByRole('link');
  await expect(rows).toHaveCount(50);
  await expect(page.getByText('50 sur 60')).toBeAttached();
  await page.getByRole('checkbox', { name: 'Comparer Entreprise 01' }).check();

  // La suite arrive toute seule en descendant.
  await page.getByRole('link', { name: 'Entreprise 50' }).scrollIntoViewIfNeeded();
  await expect(rows).toHaveCount(60);
  await page.getByRole('checkbox', { name: 'Comparer Entreprise 60' }).check();
  await page.getByRole('link', { name: 'Comparer' }).click();
  await expect(page).toHaveURL(/\/app\/applications\/compare\?first=[\w-]+&second=[\w-]+$/);
});
