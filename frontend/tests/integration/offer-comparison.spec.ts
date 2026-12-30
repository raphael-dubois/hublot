/**
 * Comparer deux annonces contre le vrai backend : l'avis arrive sans clic, il est
 * gardé, puis refait à la visite suivante quand une annonce a changé.
 */
import { api, expect, registerAndOnboard, test } from './helpers';

interface Comparison {
  preferred_id: string | null;
  summary: string;
  outdated: boolean;
}

test('an opinion comes on its own, is kept, then follows a change', async ({ page }) => {
  await registerAndOnboard(page);
  const add = async (offer: Record<string, string>) => {
    const { id } = await api<{ id: string }>(page, 'post', '/api/applications', offer);
    return id;
  };
  const nacre = await add({
    company: 'Atelier Nacre',
    job_title: 'Développeuse backend',
    salary: '38-42 k€',
    contract_type: 'cdi',
    remote_policy: 'hybrid',
    offer_text: 'Rust et Docker au quotidien.',
  });
  const opale = await add({
    company: 'Groupe Opale',
    job_title: 'Développeuse API',
    salary: '45 k€',
    contract_type: 'cdi',
    remote_policy: 'hybrid',
  });
  const saved = async () => {
    const url = `/api/applications/compare?first=${opale}&second=${nacre}`;
    return (await api<{ comparison: Comparison | null }>(page, 'get', url)).comparison;
  };

  await page.goto(`/app/applications/compare?first=${nacre}&second=${opale}`);
  const salary = page
    .getByRole('row')
    .filter({ has: page.getByRole('rowheader', { name: 'Salaire' }) });
  await expect(salary.getByRole('cell')).toHaveText(['38-42 k€', '45 k€']);
  await expect(
    page.getByText('Groupe Opale se détache : rémunération.', { exact: true }),
  ).toBeVisible();
  const advised = page.getByRole('columnheader').filter({ hasText: 'Conseil de Hublot AI' });
  await expect(advised).toContainText('Groupe Opale');
  expect(await saved()).toMatchObject({ preferred_id: opale, outdated: false });

  // L'autre annonce s'aligne : l'avis enregistré est périmé, puis refait à la visite.
  await api(page, 'patch', `/api/applications/${nacre}`, { salary: '45 k€' });
  expect(await saved()).toMatchObject({ preferred_id: opale, outdated: true });
  await page.reload();
  await expect(page.getByText(/^Rien ne sépare vraiment/)).toBeVisible();
  await expect(advised).toHaveCount(0);
  expect(await saved()).toMatchObject({ preferred_id: null, outdated: false });
  const { offer_comparisons } = await api<{ offer_comparisons: Comparison[] }>(
    page,
    'get',
    '/api/account/export',
  );
  expect(offer_comparisons).toHaveLength(1);
});
