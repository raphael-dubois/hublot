/**
 * Messages prêts à envoyer, contre l'API simulée : une relance due est écrite,
 * corrigée au clavier, copiée puis reportée ; une lettre est réécrite sur demande,
 * et l'ancienne version reste. La lettre tient sur un petit téléphone.
 */
import { expect, type Page, test } from '@playwright/test';

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

async function openApplication(page: Page, company: string) {
  await page.goto('/login');
  await page.getByLabel('Adresse e-mail').fill('alex@example.com');
  await page.getByLabel('Mot de passe', { exact: true }).fill('hublot-demo');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(/\/app$/);
  await page.goto('/app/applications');
  await page.getByRole('link', { name: company }).first().click();
  await expect(page.getByRole('heading', { name: 'Messages' })).toBeVisible();
}

test('a follow-up that is due is written, corrected, copied and postponed', async ({ page }) => {
  await openApplication(page, 'Brume Studio');
  const messages = page.getByRole('region', { name: 'Messages' });
  await expect(messages.getByRole('listitem').first()).toContainText(/Relance prévue hier/);

  await messages.getByRole('button', { name: 'Écrire ma relance' }).press('Enter');
  const drawer = page.getByRole('dialog', { name: 'Relance' });
  await expect(drawer.getByText('Hublot AI écrit votre relance…')).toBeVisible();
  const letter = drawer.getByRole('textbox', { name: 'Message' });
  await expect(letter).toHaveValue(/^Bonjour,/);

  // Un vrai clavier, plus vite que l'enregistrement : rien ne se perd.
  await letter.press('ControlOrMeta+Home');
  await letter.press('End');
  await letter.press('Backspace');
  await letter.pressSequentially(' Claire, voici une phrase tapée sans jamais attendre.', {
    delay: 45,
  });
  await expect(drawer.getByText('Enregistré')).toBeVisible();
  await expect(letter).toHaveValue(
    /^Bonjour Claire, voici une phrase tapée sans jamais attendre\./,
  );

  await expect(drawer.getByRole('link', { name: 'Ouvrir dans ma messagerie' })).toHaveAttribute(
    'href',
    /^mailto:\?subject=Ma%20candidature.*&body=Bonjour%20Claire/,
  );
  await drawer.getByRole('button', { name: 'Copier' }).click();
  await expect(drawer.getByRole('button', { name: 'Copié' })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied.replaceAll('\r\n', '\n')).toBe(await letter.inputValue());

  await drawer.getByRole('button', { name: "Reporter d'une semaine" }).click();
  await expect(drawer.getByText(/^Prochaine relance le/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(messages.getByRole('button', { name: 'Ouvrir ma relance' })).toBeFocused();

  // Tout est gardé avec la candidature, et la relance n'est plus à faire.
  await page.reload();
  await messages.getByRole('button', { name: 'Ouvrir ma relance' }).click();
  await expect(letter).toHaveValue(/^Bonjour Claire/);
  await page.goto('/app');
  await expect(page.getByRole('region', { name: 'Priorités du jour' })).toBeVisible();
  await expect(page.getByText('Brume Studio')).toHaveCount(0);
});

test('a letter is written again on request, and the old one stays', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openApplication(page, 'Océane Logistique');
  const messages = page.getByRole('region', { name: 'Messages' });
  await expect(messages.getByRole('listitem').first()).toContainText('pensez à remercier');
  await messages.getByRole('button', { name: 'Écrire ma lettre' }).click();
  const drawer = page.getByRole('dialog', { name: 'Lettre de motivation' });
  const letter = drawer.getByRole('textbox', { name: 'Message' });
  await expect(letter).toHaveValue(/demande Rust, PostgreSQL et Docker/);
  const first = await letter.inputValue();

  // La feuille montre toute la lettre : rien ne défile à l'intérieur.
  const hidden = await letter.evaluate((field) => field.scrollHeight - field.clientHeight);
  expect(hidden).toBeLessThanOrEqual(1);
  const overflow = () =>
    drawer.evaluate((panel) => panel.scrollWidth - panel.getBoundingClientRect().width);
  expect(await overflow()).toBeLessThanOrEqual(1);

  await drawer.getByLabel('Une autre version').fill('Plus court');
  await drawer.getByRole('button', { name: 'Réécrire' }).click();
  await expect(drawer.getByText('Hublot AI écrit votre lettre…')).toBeInViewport();
  const version = drawer.getByRole('combobox', { name: 'Version' });
  await expect(version).toBeVisible();
  expect((await letter.inputValue()).length).toBeLessThan(first.length);
  expect(await overflow()).toBeLessThanOrEqual(1);

  await version.selectOption({ index: 1 });
  await expect(letter).toHaveValue(first);
});
