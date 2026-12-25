/**
 * Bilan de la recherche, contre l'API simulée : ouvert au clavier à côté de la
 * liste, il garde ses filtres, conclut quand une source se détache, et mène aux
 * candidatures à compléter. Il tient sur un téléphone.
 */
import { expect, type Page, test } from '@playwright/test';

async function openApplications(page: Page, search = '') {
  await page.goto('/login');
  await page.getByLabel('Adresse e-mail').fill('alex@example.com');
  await page.getByLabel('Mot de passe', { exact: true }).fill('hublot-demo');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(/\/app$/);
  await page.goto(`/app/applications${search}`);
  // La page affichée, l'API simulée répond.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Candidatures');
}

/** Ajoute des candidatures par l'API simulée, qui vit dans la page. */
async function add(page: Page, count: number, status: string, source: string | null) {
  await page.evaluate(
    async (fields) => {
      for (let i = 0; i < fields.count; i += 1)
        await fetch('/api/applications', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ company: `Entreprise ${i}`, job_title: 'Poste', ...fields }),
        });
    },
    { count, status, source },
  );
}

test('the review concludes once a source stands out', async ({ page }) => {
  await openApplications(page, '?status=applied&view=list');
  await page.getByRole('radio', { name: 'Liste' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/\?status=applied&view=review$/);
  await expect(page.getByRole('heading', { name: 'Rien ne se détache nettement.' })).toBeVisible();
  await expect(page.getByText('1 entretien pour 4 candidatures envoyées.')).toBeVisible();

  await add(page, 3, 'interview', 'referral');
  await add(page, 1, 'rejected', 'referral');
  await add(page, 6, 'applied', 'indeed');
  await add(page, 2, 'applied', null);
  await page.reload();
  await expect(
    page.getByRole('heading', { name: /^Ce qui marche le mieux.: la recommandation\.$/ }),
  ).toBeVisible();
  const sources = page.getByRole('region', { name: 'Par source' });
  await expect(sources.getByRole('listitem').first()).toHaveText(/^Recommandation75.%3 sur 4$/);

  await sources.getByRole('link', { name: 'Compléter' }).click();
  await expect(page).toHaveURL(/\?source=none&view=list$/);
  await expect(page.getByRole('table').getByRole('link')).toHaveCount(2);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true });

  test('the rates fit, name and figures above the bar', async ({ page }) => {
    await openApplications(page);
    await add(page, 3, 'interview', 'welcome_to_the_jungle');
    await add(page, 5, 'applied', 'company_site');
    await page.reload();
    await page.locator('label', { hasText: 'Bilan' }).tap();
    const sources = page.getByRole('region', { name: 'Par source' });
    await expect(sources.getByText('Welcome to the Jungle')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBe(0);
  });
});
