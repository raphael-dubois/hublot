/**
 * La page d'accueil et sa ligne, dans un vrai navigateur (API simulée par MSW).
 */
import { expect, test } from '@playwright/test';
import { captureForReadme } from './helpers';

test('landing page tells the journey and leads to registration', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    "Votre parcours n'est pas une ligne droite.",
  );
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(7);
  await expect(page.getByRole('heading', { name: 'Vous répétez à voix haute.' })).toBeVisible();

  await page.getByRole('main').getByRole('link', { name: 'Créer mon compte' }).first().click();
  await expect(page).toHaveURL(/\/register$/);
});

test('the line follows the scroll and ends around the button', async ({ page }) => {
  await page.goto('/');
  const suns = page.locator('circle[data-part="sun"]');
  const raised = page.locator('circle[data-part="sun"][data-up]');
  await expect(suns).toHaveCount(8);
  // Le premier soleil se lève sans qu'on défile ; le dernier attend.
  await expect(suns.first()).toHaveAttribute('data-up', '');
  await expect(suns.last()).not.toHaveAttribute('data-up');

  await page.mouse.move(700, 500);
  await page.mouse.wheel(0, 20_000);
  await expect(raised).toHaveCount(8, { timeout: 15_000 });
  await expect(page.locator('[data-part="glow"]')).toHaveAttribute('opacity', '0', {
    timeout: 15_000,
  });

  // La ligne finit à l'endroit exact du bouton, tel que le navigateur l'a mis en page.
  const button = page.getByRole('main').getByRole('link', { name: 'Créer mon compte' }).last();
  const box = (await button.boundingBox())!;
  const end = await page.locator('[data-part="ink"]').evaluate((element) => {
    const path = element as SVGPathElement;
    const { x, y } = path.getPointAtLength(path.getTotalLength());
    const { left, top } = path.ownerSVGElement!.getBoundingClientRect();
    return { x: x + left, y: y + top };
  });
  expect(Math.abs(end.y - (box.y - 9))).toBeLessThan(2);
  expect(end.x).toBeGreaterThan(box.x - 12);
  expect(end.x).toBeLessThan(box.x + box.width);
});

test('the landing page fits a phone, in both themes and without motion', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await page.goto('/');

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('[data-part="ink"]')).toBeAttached();
  await expect(page.locator('[data-part="glow"]')).toHaveCount(0);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBe(0);
  // « Se connecter » reste dans l'en-tête, « Créer un compte » laisse la place.
  const account = page.getByRole('navigation', { name: 'Compte' });
  await expect(account.getByRole('link', { name: 'Se connecter' })).toBeVisible();
  await expect(account.getByRole('link', { name: 'Créer un compte' })).toBeHidden();
});

test('private pages redirect to login and keep the requested page', async ({ page }) => {
  await page.goto('/app/journal');

  await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fjournal$/);
});

test('captures the landing page for the README', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  await captureForReadme(page, 'screenshot-landing.png');
});
