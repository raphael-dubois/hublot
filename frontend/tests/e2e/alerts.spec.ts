/**
 * Recevoir ses alertes ailleurs, contre l'API simulée : l'e-mail du matin, activé par un
 * code, et le téléphone, ajouté depuis une recherche.
 */
import { expect, type Page, test } from '@playwright/test';

async function loginAsDemo(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/login');
  await page.getByLabel('Adresse e-mail').fill('alex@example.com');
  await page.getByLabel('Mot de passe', { exact: true }).fill('hublot-demo');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(/\/app$/);
}

async function search(page: Page) {
  await page.goto('/app/offers');
  await expect(page.getByLabel('Poste')).toHaveValue('Développeur backend');
  await page.getByLabel('Lieu').press('Enter');
  await expect(page.getByText(/^5 offres répondent/)).toBeVisible();
}

const elsewhere = (page: Page) => page.getByRole('link', { name: /^Les recevoir aussi/ });

test('the morning e-mail starts once its code is copied', async ({ page }) => {
  await loginAsDemo(page);
  await search(page);
  await elsewhere(page).click();
  await expect(page.getByRole('heading', { name: 'Alertes' })).toBeFocused();

  const email = page.getByRole('switch', { name: 'Un e-mail le matin' });
  await email.press('Space');
  await expect(page.getByText('Un code est parti à alex@example.com.')).toBeVisible();
  const code = page.getByLabel('Code reçu par e-mail');
  await expect(code).toBeFocused();
  await page.keyboard.type('000000');
  await page.keyboard.press('Enter');
  await expect(page.getByText("Ce n'est pas le bon code.")).toBeVisible();
  await code.fill('123456');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Vos e-mails sont activés.')).toBeVisible();
  await expect(email).toBeFocused();
  await expect(email).toBeChecked();

  // Un ordinateur ne reçoit rien : la page le dit, sans rien proposer.
  await expect(page.getByText('Ouvrez cette page sur votre téléphone')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ajouter ce téléphone' })).toBeHidden();

  // La recherche n'a plus rien à proposer.
  await page.goto('/app/offers');
  await expect(page.getByRole('switch', { name: "M'alerter des nouvelles offres" })).toBeChecked();
  await expect(elsewhere(page)).toBeHidden();
});

test.describe('on a phone', () => {
  test.use({
    viewport: { width: 360, height: 740 },
    hasTouch: true,
    permissions: ['notifications'],
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36',
  });

  test('this phone is added, then removed', async ({ page }) => {
    // Sans écran, Chromium dit toujours que les notifications sont refusées.
    await page.addInitScript(() =>
      Object.defineProperty(Notification, 'permission', { get: () => 'default' }),
    );
    await loginAsDemo(page);
    await page.goto('/app/settings?section=alerts');
    await page.getByRole('button', { name: 'Ajouter ce téléphone' }).tap();
    await expect(page.getByText('Ce téléphone recevra vos alertes.')).toBeVisible();
    const phone = page.getByRole('listitem').filter({ hasText: 'Chrome sur Android' });
    await expect(phone).toContainText('Ce téléphone');

    // Rien ne dépasse à 360 px.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);

    await page.reload();
    await expect(phone).toContainText('Ce téléphone');
    await phone.getByRole('button', { name: 'Retirer Chrome sur Android' }).tap();
    await expect(page.getByRole('button', { name: 'Ajouter ce téléphone' })).toBeVisible();
  });
});
