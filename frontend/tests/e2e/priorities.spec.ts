/**
 * Priorités du jour, contre l'API simulée : au clavier, le premier bouton ouvre
 * une simulation déjà réglée ; une fois terminée, l'entretien n'est plus une
 * priorité. Sur un téléphone, une relance s'écrit d'un geste, puis disparaît.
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

const priorities = (page: Page) => page.getByRole('region', { name: 'Priorités du jour' });
const backToDashboard = (page: Page) =>
  page
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: "Aujourd'hui" })
    .click();

test('an interview stays a priority until a simulation is finished', async ({ page }) => {
  await loginAsDemo(page);
  const first = priorities(page).getByRole('listitem').first();
  await expect(first).toContainText('Préparez votre entretien chez Océane Logistique.');
  await expect(first).toContainText('dans 3 jours');
  await expect(page.getByRole('heading', { name: 'Ensuite' })).toHaveCount(0);

  await first.getByRole('link', { name: "M'entraîner" }).press('Enter');
  const prep = page.getByRole('dialog', { name: 'Préparer une simulation' });
  await expect(prep.getByRole('radio', { name: /^Entretien technique/ })).toBeChecked();
  await expect(prep.getByLabel('Candidature liée').locator('option:checked')).toHaveText(
    /^Océane Logistique/,
  );
  // Le tour annoncé par la priorité, pas le suivant.
  await expect(prep.getByText('Vous préparez le 2ᵉ tour.')).toBeVisible();
  await prep.getByRole('radio', { name: /Par écrit/ }).check();
  await prep.getByRole('button', { name: 'Entrer dans la salle' }).click();
  await page.getByRole('button', { name: "Commencer l'entretien" }).click();
  const answer = page.getByLabel('Votre réponse écrite');
  await expect(answer).toBeVisible({ timeout: 30_000 });
  await answer.fill("J'ai réduit le temps de réponse d'une API de 2 secondes à 200 ms.");
  await page.getByRole('button', { name: 'Envoyer ma réponse' }).click();
  await expect(page.getByText('Question 2 sur 6')).toBeVisible();
  await page.getByRole('button', { name: "Arrêter l'entretien" }).click();
  await page.getByRole('button', { name: 'Arrêter et voir le bilan' }).click();
  await expect(page).toHaveURL(/\/results$/, { timeout: 15_000 });

  // L'entretien reste prévu, sans être une priorité.
  await backToDashboard(page);
  await expect(priorities(page)).not.toContainText('Océane Logistique');
  await expect(page.getByRole('region', { name: 'Ensuite' })).toContainText('Océane Logistique');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true });

  test('a follow-up is written from the dashboard, then leaves the priorities', async ({
    page,
  }) => {
    await loginAsDemo(page);
    const followUp = priorities(page).getByRole('listitem').filter({ hasText: 'Brume Studio' });
    await expect(followUp).toContainText('relance prévue hier');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBe(0);

    // Le bouton mène droit à la section, son titre sous la barre du haut.
    await followUp.getByRole('link', { name: 'Écrire ma relance' }).tap();
    const title = page.getByRole('heading', { name: 'Messages' });
    await expect(title).toBeFocused();
    const top = await title.evaluate((heading) => heading.getBoundingClientRect().top);
    const bar = await page.getByRole('banner').boundingBox();
    expect(top).toBeGreaterThan(bar!.y + bar!.height);
    await expect(title).toBeInViewport();

    const messages = page.getByRole('region', { name: 'Messages' });
    await messages.getByRole('button', { name: 'Écrire ma relance' }).tap();
    const drawer = page.getByRole('dialog', { name: 'Relance' });
    await expect(drawer.getByRole('textbox', { name: 'Message' })).toHaveValue(/^Bonjour,/);
    await drawer.getByRole('button', { name: 'Fermer le panneau' }).tap();

    // Écrite, elle n'est plus une priorité ; la date se reporte juste en dessous.
    await page.goBack();
    await expect(priorities(page)).toBeVisible();
    await expect(priorities(page)).not.toContainText('Brume Studio');
    const next = page.getByRole('region', { name: 'Ensuite' });
    await next.getByRole('button', { name: "Reporter d'une semaine" }).tap();
    await expect(next).toHaveCount(0);
  });
});
