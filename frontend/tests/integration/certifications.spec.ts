/**
 * Certifications contre le vrai backend, avec son vrai catalogue : Hublot
 * conseille de lui-même, et l'API garde les choix de la personne.
 */
import { api, expect, registerAndOnboard, test } from './helpers';

interface Overview {
  items: { certification: { id: string }; status: string; skills: string[] }[];
  outdated: boolean;
}

test('real certifications are advised, chosen and found', async ({ page }) => {
  await registerAndOnboard(page);
  await api(page, 'post', '/api/skills', { name: 'Kubernetes' });

  await page.goto('/app/skills');
  const section = page.getByRole('region', { name: 'Certifications', exact: true });
  await expect(section.getByRole('heading', { name: /\(CKA\)$/ })).toBeVisible();
  await section.getByRole('button', { name: /^Je la prévois : .*\(CKA\)$/ }).click();
  const mine = section.getByRole('region', { name: 'Vos certifications' });
  await expect(mine.getByRole('region', { name: 'Prévues' })).toContainText('(CKA)');

  await mine.getByRole('button', { name: 'Ajouter une certification' }).click();
  const panel = page.getByRole('dialog', { name: 'Ajouter une certification' });
  await panel.getByLabel('Rechercher').fill('sécurité incendie');
  await expect(panel.getByRole('listitem').first()).toContainText('SSIAP');
  await panel.getByLabel('Rechercher').fill('Toeic');
  await panel.getByRole('button', { name: /^Je l'ai : .*TOEIC/ }).click();
  await expect(panel.getByRole('button', { name: /^Je l'ai/, pressed: true })).toBeVisible();

  // Ce que le backend a réellement enregistré, et ce qu'il exporte.
  const { items, outdated } = await api<Overview>(page, 'get', '/api/certifications');
  const statuses = Object.fromEntries(
    items.map(({ certification, status }) => [certification.id, status]),
  );
  expect(statuses).toMatchObject({ cka: 'planned', RS7229: 'passed' });
  expect(outdated).toBe(false);
  const exported = await api<{ certifications: Overview['items'] }>(
    page,
    'get',
    '/api/account/export',
  );
  expect(exported.certifications).toEqual(items);
});
