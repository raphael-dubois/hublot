/**
 * Offres contre le vrai backend, avec ses offres de démonstration : la recherche
 * est gardée, une offre écartée ne revient pas, une offre suivie devient une
 * candidature avec le texte de l'annonce. Le serveur de cette suite ouvre la
 * recherche à tous les comptes (`JOB_SEARCH_ACCESS`).
 */
import type { Application, JobSearch, Paginated } from '../../src/api/types';
import { api, expect, registerAndOnboard, test } from './helpers';

test('offers are searched, put aside and followed', async ({ page }) => {
  await registerAndOnboard(page);
  const { access } = await api<JobSearch>(page, 'get', '/api/job-search');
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
  await expect(page.getByLabel('Poste')).toHaveValue('comptable général');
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
