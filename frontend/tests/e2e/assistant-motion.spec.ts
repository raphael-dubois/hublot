/**
 * Le mouvement de Hublot AI, l'assistant, dans un vrai navigateur : la fenêtre
 * s'ouvre à l'horizon de l'orbe (opaque, jamais en fondu) et s'y referme, l'orbe repliée ne
 * cache jamais la fin d'une page, et rien ne bouge avec le mouvement réduit.
 */
import { type Locator, type Page, expect, test } from '@playwright/test';

async function loginAsDemo(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Adresse e-mail').fill('alex@example.com');
  await page.getByLabel('Mot de passe', { exact: true }).fill('hublot-demo');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(/\/app$/);
}

/** Les animations en cours sur un élément : propriétés animées et opacité la plus basse. */
function animationsOf(locator: Locator) {
  return locator.evaluate((element) =>
    element.getAnimations().map((animation) => {
      const frames = (animation.effect as KeyframeEffect).getKeyframes();
      return {
        clip: frames.map((frame) => String(frame.clipPath ?? '')),
        opacity: Math.min(...frames.map((frame) => Number(frame.opacity ?? 1))),
      };
    }),
  );
}

async function overlaps(a: Locator, b: Locator): Promise<boolean> {
  const [boxA, boxB] = [await a.boundingBox(), await b.boundingBox()];
  if (!boxA || !boxB) return false;
  return !(
    boxA.x + boxA.width <= boxB.x ||
    boxB.x + boxB.width <= boxA.x ||
    boxA.y + boxA.height <= boxB.y ||
    boxB.y + boxB.height <= boxA.y
  );
}

test.describe('on a laptop', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('the window opens from the horizon of the orb, opaque, and closes back', async ({
    page,
  }) => {
    await loginAsDemo(page);
    await page.getByRole('button', { name: "Ouvrir Hublot AI, l'assistant" }).click();
    const dialog = page.getByRole('dialog', { name: 'Hublot AI' });

    // Une ligne à la hauteur de l'orbe qui s'ouvre, jamais un fondu de la surface.
    const opening = await animationsOf(dialog);
    expect(opening.some(({ clip }) => clip[0]?.startsWith('inset('))).toBe(true);
    expect(opening.every(({ opacity }) => opacity === 1)).toBe(true);
    await expect(dialog).toHaveCSS('opacity', '1');
    await expect(page.getByRole('textbox', { name: 'Écrire à Hublot AI' })).toBeFocused();

    // L'accueil s'anime : l'orbe se dessine, puis les questions arrivent.
    await expect(dialog.getByRole('button', { name: /Par quoi commencer/ })).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: "Ouvrir Hublot AI, l'assistant" })).toBeFocused();
  });

  test('the folded orb never hides the end of the page', async ({ page }) => {
    await loginAsDemo(page);
    const orb = page.getByRole('button', { name: "Ouvrir Hublot AI, l'assistant" });
    const link = page.getByRole('link', { name: 'Ouvrir le journal' });
    await page.mouse.wheel(0, 4000);
    await expect(link).toBeInViewport();
    expect(await overlaps(orb, link)).toBe(false);
  });

  test('a question shows the conversation orb, then the answer', async ({ page }) => {
    await loginAsDemo(page);
    await page.getByRole('button', { name: "Ouvrir Hublot AI, l'assistant" }).click();
    const dialog = page.getByRole('dialog', { name: 'Hublot AI' });
    await page.getByRole('textbox', { name: 'Écrire à Hublot AI' }).fill('Par quoi commencer ?');
    await page.keyboard.press('Enter');
    await expect(dialog.getByText(/Ceci est une réponse de démonstration/)).toBeVisible();
    // La coche se pose près du message, dans l'orbe de la conversation.
    await expect(dialog.locator('[class*="liveMark"] svg')).toHaveAttribute(
      'data-state',
      /done|idle/,
    );
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the orb keeps clear of the content, and the window takes the screen', async ({ page }) => {
    await loginAsDemo(page);
    const orb = page.getByRole('button', { name: "Ouvrir Hublot AI, l'assistant" });
    await page.mouse.wheel(0, 6000);
    const last = page.locator('#contenu a').last();
    await expect(last).toBeInViewport();
    expect(await overlaps(orb, last)).toBe(false);

    await orb.click();
    const dialog = page.getByRole('dialog', { name: 'Hublot AI' });
    await expect(dialog).toBeVisible();
    const box = await dialog.boundingBox();
    expect(box?.width).toBe(390);
  });
});

test('nothing moves with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await loginAsDemo(page);
  await page.getByRole('button', { name: "Ouvrir Hublot AI, l'assistant" }).click();
  const dialog = page.getByRole('dialog', { name: 'Hublot AI' });
  expect(await animationsOf(dialog)).toEqual([]);
  await expect(dialog.locator('[data-welcome]')).toBeVisible();
  await expect(dialog.locator('svg[data-motion="still"]').first()).toBeVisible();
});
