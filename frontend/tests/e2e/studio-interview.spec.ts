/**
 * La section « Entretien » du Studio (présente seulement en développement) :
 * l'entretien simulé enchaîne les étapes de la salle, avec la même orbe et la
 * même étiquette en pastille ; chaque recruteur a son orbe.
 */
import { expect, test } from '@playwright/test';

test('the simulated interview goes from the question to the results', async ({ page }) => {
  await page.goto('/studio?recruiter=dusk#interview');
  const room = page.locator('#interview-demo');
  const orb = room.locator('svg[data-state]');
  await expect(orb).toHaveAttribute('data-variant', 'dusk');
  await expect(room.getByText('Isabelle, directrice des ressources humaines')).toBeVisible();

  // Le déroulé avance tout seul : la question, à vous, l'écoute, la réflexion…
  await expect(room).toHaveAttribute('data-phase', 'speaking', { timeout: 5_000 });
  await expect(orb).toHaveAttribute('data-state', 'speaking');
  await expect(room).toHaveAttribute('data-phase', 'recording', { timeout: 10_000 });
  await expect(orb).toHaveAttribute('data-state', 'listening');
  await expect(room.getByText('Micro ouvert', { exact: true })).toBeVisible();
  await expect(room).toHaveAttribute('data-phase', 'sending', { timeout: 10_000 });
  // En pause, l'étape ne change plus.
  await page.getByRole('button', { name: 'Mettre en pause' }).click();
  await expect(orb).toHaveAttribute('data-state', 'thinking');
  await expect(room.getByText('Isabelle réfléchit…')).toBeVisible();
  await page.waitForTimeout(3_500);
  await expect(room).toHaveAttribute('data-phase', 'sending');

  // Un autre recruteur, une autre orbe ; le déroulé recommence.
  await page.getByRole('radio', { name: 'Thomas' }).check({ force: true });
  await expect(orb).toHaveAttribute('data-variant', 'noon');
  await expect(room).toHaveAttribute('data-phase', 'intro');
});

test('every recruiter has an orb, in every state', async ({ page }) => {
  await page.goto('/studio#interview');
  for (const hour of ['morning', 'noon', 'afternoon', 'evening', 'dusk']) {
    const row = page.locator(`ul[data-recruiter="${hour}"] svg[data-state]`);
    await expect(row).toHaveCount(6);
    await expect(row.first()).toHaveAttribute('data-variant', hour);
  }
});
