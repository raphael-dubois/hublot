/**
 * Ce que seul un vrai navigateur peut dire : la largeur d'une page, ce qui tient
 * à l'écran, et l'endroit où se place le focus quand un panneau s'ouvre.
 */
import { expect, type Page, test } from '@playwright/test';

async function openPage(page: Page, path: string) {
  await page.goto('/login');
  await page.getByLabel('Adresse e-mail').fill('alex@example.com');
  await page.getByLabel('Mot de passe', { exact: true }).fill('hublot-demo');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(/\/app$/);
  await page.goto(path);
}

test('the board scrolls inside a phone screen, not the page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openPage(page, '/app/applications');
  await expect(page.getByRole('link', { name: 'Océane Logistique' })).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBe(390);
});

test('the six columns of the board fit beside the menu on a laptop', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPage(page, '/app/applications');
  const board = page.getByRole('region', { name: 'Acceptées' }).locator('xpath=..');
  await expect(board).toBeVisible();
  expect(await board.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
});

test('on a phone, nothing hides behind the bars', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await openPage(page, '/app/applications?view=list');
  const ticks = page.getByRole('checkbox', { name: /^Comparer / });
  await ticks.nth(0).check();
  await ticks.nth(1).check();
  const compare = (await page.getByRole('group', { name: 'Comparaison' }).boundingBox())!;
  const tabs = (await page.getByRole('navigation', { name: 'Pages du quotidien' }).boundingBox())!;
  expect(compare.y + compare.height).toBeLessThanOrEqual(tabs.y);

  // Une section ouverte par son adresse s'arrête sous la barre du haut.
  await page.goto('/app/settings?section=appearance');
  const title = page.getByRole('heading', { name: 'Apparence', exact: true });
  await expect(title).toBeInViewport();
  const top = (await page.getByRole('banner').boundingBox())!;
  await expect(async () => {
    const box = (await title.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(top.y + top.height);
  }).toPass();
});

test('the bar of the interview room fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openPage(page, '/app/interviews?kind=hr');
  const prep = page.getByRole('dialog', { name: 'Préparer une simulation' });
  await prep.getByRole('radio', { name: /Par écrit/ }).check();
  await prep.getByRole('button', { name: 'Entrer dans la salle' }).click();
  // Les noms complets restent lus par un lecteur d'écran.
  for (const name of ["Arrêter l'entretien", 'Masquer les sous-titres'])
    await expect(page.getByRole('button', { name })).toBeInViewport({ ratio: 0.99 });
});

test('adding a skill starts in its field', async ({ page }) => {
  await openPage(page, '/app/skills');
  await page.getByRole('button', { name: 'Ajouter une compétence' }).click();
  await expect(page.getByRole('textbox', { name: 'Compétence' })).toBeFocused();
});

test('the assistant opens on its whole greeting', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openPage(page, '/app');
  await page.getByRole('button', { name: "Ouvrir Hublot AI, l'assistant" }).click();
  // Ni l'orbe, en haut, ni la dernière question, en bas, ne sont coupées.
  await expect(page.locator('[data-welcome] [data-panel-mark]')).toBeInViewport({ ratio: 0.99 });
  await expect(
    page.getByRole('list', { name: 'Questions pour commencer' }).getByRole('button').last(),
  ).toBeInViewport({ ratio: 0.99 });
});

test('the bubble of Hublot rests on the horizon of a new application', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openPage(page, '/app/applications?new=1');
  const drawer = page.getByRole('dialog', { name: 'Nouvelle candidature' });
  await expect(drawer.getByText("Collez l'annonce, Hublot AI remplit la suite.")).toBeVisible();
  const gap = await drawer.locator('svg [data-part="frame"]').evaluate((bubble) => {
    // L'horizon est la bordure basse, d'un pixel, de la bande où l'on colle l'annonce.
    const band = bubble.closest('svg')?.parentElement?.parentElement;
    return bubble.getBoundingClientRect().bottom - (band?.getBoundingClientRect().bottom ?? 0);
  });
  expect(Math.abs(gap)).toBeLessThan(1.5);
});

test('the folded chatbot never covers the page, on any screen', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openPage(page, '/app');
  const bubble = page.getByRole('button', { name: "Ouvrir Hublot AI, l'assistant" });
  for (const width of [1100, 1280, 1440, 1560]) {
    await page.setViewportSize({ width, height: 800 });
    const box = await bubble.boundingBox();
    const right = await page.locator('#contenu').evaluate((main) => {
      const content = main.lastElementChild!;
      return (
        content.getBoundingClientRect().right - parseFloat(getComputedStyle(content).paddingRight)
      );
    });
    expect(box!.x, `à ${width} px`).toBeGreaterThanOrEqual(right);
  }
  // Le contour du signe se pose sur le bord du bouton, à un pixel près.
  const button = (await bubble.boundingBox())!;
  const outline = (await bubble.locator('[data-part="frame"]').boundingBox())!;
  for (const side of ['x', 'y', 'width', 'height'] as const)
    expect(Math.abs(button[side] - outline[side]), side).toBeLessThan(1.5);

  // Téléphone et tablette : dans la barre du haut, à côté du compte.
  for (const width of [390, 820]) {
    await page.setViewportSize({ width, height: 844 });
    const box = await bubble.boundingBox();
    const top = await page.locator('#contenu').evaluate((main) => main.getBoundingClientRect().top);
    expect(box!.y + box!.height, `à ${width} px`).toBeLessThanOrEqual(top);
  }
});
