/**
 * Offres contre le vrai backend, avec ses offres de démonstration : les recherches sont
 * gardées, une offre écartée dans l'une ne revient dans aucune autre, une offre suivie
 * devient une candidature avec le texte de l'annonce. Le serveur de cette suite ouvre la
 * recherche à tous les comptes (`JOB_SEARCH_ACCESS`).
 */
import type {
  Application,
  JobSearchesOverview,
  NotificationsOverview,
  Paginated,
} from '../../src/api/types';
import { api, expect, registerAndOnboard, test } from './helpers';

test('offers are searched, put aside and followed', async ({ page }) => {
  await registerAndOnboard(page);
  const { access } = await api<JobSearchesOverview>(page, 'get', '/api/job-searches');
  test.skip(access !== 'open' || Boolean(process.env.E2E_BASE_URL), 'needs the demo offers');

  await page.getByRole('link', { name: 'Offres', exact: true }).click();
  await page.getByRole('button', { name: 'Chercher', exact: true }).click();
  await expect(page.getByText('Ce champ est obligatoire.')).toBeVisible();
  await page.getByLabel('Poste').fill('comptable général');
  await page.getByLabel('Lieu').fill('69003 Lyon');
  await page.getByRole('button', { name: 'Chercher', exact: true }).click();
  await expect(page.getByText(/^5 offres répondent à votre recherche/)).toBeVisible();

  // Gardée sur le serveur : elle est là après un rechargement.
  await page.reload();
  const searches = page.getByRole('navigation', { name: 'Mes recherches' });
  await expect(searches.getByRole('link', { name: /^comptable général/ })).toHaveAttribute(
    'aria-current',
    'page',
  );
  const reading = page.getByRole('region', { name: 'Comptable général (H/F)' });
  await expect(reading).toContainText('Offre de démonstration');
  await reading.getByRole('button', { name: 'Suivre cette offre' }).click();
  await expect(reading.getByRole('link', { name: 'Voir ma candidature' })).toBeVisible();

  const { items } = await api<Paginated<Application>>(page, 'get', '/api/applications');
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({
    company: 'Atelier Nova',
    job_title: 'Comptable général (H/F)',
    location: 'Lyon',
    source: 'linkedin',
    status: 'wishlist',
  });
  expect(items[0]?.offer_text).toContain('Vos missions');

  await page.getByRole('button', { name: 'Comptable général confirmé (H/F)' }).click();
  await page.getByRole('button', { name: 'Écarter' }).click();
  await expect(page.getByText('Offre écartée.')).toBeVisible();
  await page.reload();
  await expect(page.getByText(/^4 offres répondent à votre recherche/)).toBeVisible();
  await expect(page.getByText('Banque Horizon')).toHaveCount(0);
});

test('a second search shares its offers, and keeps its own settings', async ({ page }) => {
  await registerAndOnboard(page);
  const list = () => api<JobSearchesOverview>(page, 'get', '/api/job-searches');
  test.skip((await list()).access !== 'open' || Boolean(process.env.E2E_BASE_URL), 'needs demo');
  const first = { query: 'comptable général', place: 'Lyon', contract_type: 'cdi' };
  await api(page, 'post', '/api/job-searches', first);

  await page.goto('/app/offers');
  await page.getByRole('link', { name: 'Ajouter une recherche' }).click();
  await page.getByLabel('Poste').fill('comptable général');
  await page.getByLabel('Contrat').selectOption('Tous');
  await page.getByRole('button', { name: 'Chercher', exact: true }).click();
  await expect(page.getByText(/^5 offres répondent à votre recherche/)).toBeVisible();

  // Écartée ici, elle quitte aussi la première recherche.
  await page.getByRole('button', { name: 'Comptable général confirmé (H/F)' }).click();
  await page.getByRole('button', { name: 'Écarter' }).click();
  await expect(page.getByText('Offre écartée.')).toBeVisible();
  const searches = page.getByRole('navigation', { name: 'Mes recherches' });
  await searches.getByRole('link', { name: /CDI, Lyon, 30 km$/ }).click();
  await expect(page.getByText(/^2 offres répondent à votre recherche/)).toBeVisible();

  // Un site, un nom, une alerte : tout est gardé sur le serveur.
  await page.getByRole('button', { name: 'Tous les sites' }).click();
  await page.getByRole('checkbox', { name: /^Sites des employeurs/ }).check();
  await expect(page.getByText('Une offre répond à votre recherche.')).toBeVisible();
  await expect(searches.getByRole('link', { name: /Sites des employeurs$/ })).toBeVisible();
  await page.getByRole('switch', { name: "M'alerter des nouvelles offres" }).click();
  await page.getByRole('button', { name: /^Modifier/ }).click();
  await page.getByLabel(/^Nom/).fill('En CDI');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(searches.getByRole('link', { name: /^En CDI/ })).toBeVisible();
  const { items } = await list();
  expect(items).toHaveLength(2);
  expect(items[0]).toMatchObject({ name: 'En CDI', alerts: false, new_offers: 0 });
  expect(items[0]?.criteria.sites).toEqual(['company_site']);

  await page.getByRole('button', { name: 'Modifier « En CDI »' }).click();
  await page.getByRole('button', { name: 'Supprimer' }).click();
  await page.getByRole('button', { name: 'Supprimer la recherche' }).click();
  await expect(page.getByText(/^4 offres répondent à votre recherche/)).toBeVisible();

  // Rien n'est arrivé depuis : la cloche le dit.
  const { unread } = await api<NotificationsOverview>(page, 'get', '/api/notifications');
  expect(unread).toBe(0);
  await page.getByRole('button', { name: 'Notifications' }).click();
  await expect(page.getByText('Rien de neuf. Hublot vous préviendra ici.')).toBeVisible();
});
