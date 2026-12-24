/**
 * Certifications, contre l'API simulée (MSW) : une fois les annonces lues,
 * Hublot conseille de lui-même ; la personne choisit, puis ajoute une
 * certification qu'elle a déjà.
 */
import { expect, test } from '@playwright/test';

test('certifications are advised, planned, and added from a search', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Adresse e-mail').fill('alex@example.com');
  await page.getByLabel('Mot de passe', { exact: true }).fill('hublot-demo');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(/\/app$/);
  // Les annonces disent quoi prouver : elles sont lues d'abord.
  await page.evaluate(async () => {
    const response = await fetch('/api/applications');
    const { items } = (await response.json()) as {
      items: { id: string; offer_text: string | null }[];
    };
    for (const { id } of items.filter((offer) => offer.offer_text))
      await fetch(`/api/applications/${id}/analyze`, { method: 'POST' });
  });

  await page.goto('/app/skills');
  const section = page.getByRole('region', { name: 'Certifications', exact: true });
  const advice = section
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: /\(CKA\)$/ }) });
  await expect(advice).toContainText('« Kubernetes »');
  await advice.getByRole('button', { name: /^Je la prévois/ }).click();
  await expect(page.getByText('Ajoutée à vos certifications prévues.')).toBeVisible();
  const mine = section.getByRole('region', { name: 'Vos certifications' });
  await expect(mine.getByRole('region', { name: 'Prévues' })).toContainText('(CKA)');

  // Au clavier : le panneau s'ouvre sur la recherche, Échap le referme.
  await mine.getByRole('button', { name: 'Ajouter une certification' }).press('Enter');
  const panel = page.getByRole('dialog', { name: 'Ajouter une certification' });
  await expect(panel.getByLabel('Rechercher')).toBeFocused();
  await page.keyboard.type('pix');
  await panel.getByRole('button', { name: "Je l'ai : Certificat Pix" }).click();
  await expect(
    panel.getByRole('button', { name: "Je l'ai : Certificat Pix", pressed: true }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();

  // Tout est gardé d'une visite à l'autre.
  await page.reload();
  await expect(mine.getByRole('region', { name: 'Prévues' })).toContainText('(CKA)');
  await expect(mine.getByRole('region', { name: 'Obtenues' })).toContainText('Certificat Pix');
  await expect(advice).toHaveCount(0);
});
