/**
 * Le Studio (présent seulement en développement) : le logo, l'orbe et les
 * emplacements réservés ; une orbe animée bouge, se met en pause hors écran,
 * et reste immobile quand le mouvement est réduit.
 */
import { type Locator, type Page, expect, test } from '@playwright/test';

/** Le soleil de l'orbe : il monte et descend un peu, même au repos. */
function sun(orb: Locator): Locator {
  return orb.locator('path[data-part="sun"]');
}

async function sunAfter(page: Page, orb: Locator, ms: number): Promise<string | null> {
  await page.waitForTimeout(ms);
  return sun(orb).getAttribute('d');
}

test('the Studio shows the logo, the orb and the reserved sections', async ({ page }) => {
  await page.goto('/studio');

  await expect(page.getByRole('heading', { level: 1, name: 'Studio' })).toBeVisible();
  for (const name of ['Logo', 'Orbe', 'Entretien', 'Chatbot', 'Micro-interactions']) {
    await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
  }
  await page.getByRole('radio', { name: 'Réfléchit' }).check({ force: true });
  await expect(page.getByText("L'orbe réfléchit.")).toBeVisible();
});

test('a live orb moves, and pauses once off screen', async ({ page }) => {
  await page.goto('/studio#orb');
  const stage = page.locator('[class*="_stage_"] svg');
  await expect(stage).toHaveAttribute('data-motion', 'live');
  const first = await sun(stage).getAttribute('d');
  expect(await sunAfter(page, stage, 400)).not.toBe(first);

  // Une orbe de la dernière rangée, hors écran en haut de page, ne calcule rien.
  await page.goto('/studio');
  const offscreen = page.locator('ul[aria-label="Petites tailles"] svg').last();
  await expect(offscreen).toHaveAttribute('data-motion', 'live');
  const still = await sunAfter(page, offscreen, 200);
  expect(await sunAfter(page, offscreen, 400)).toBe(still);
});

test('nothing moves with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/studio?state=speaking&voice=1#orb');
  const stage = page.locator('[class*="_stage_"] svg');
  await expect(stage).toHaveAttribute('data-motion', 'still');
  const first = await sun(stage).getAttribute('d');
  expect(first).toMatch(/^M/);
  expect(await sunAfter(page, stage, 400)).toBe(first);
});
