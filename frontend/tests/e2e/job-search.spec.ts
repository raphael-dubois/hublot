/**
 * Offres, contre l'API simulée. Sur ordinateur, l'annonce se lit à côté de la
 * liste, au clavier comme à la souris, et devient une candidature. Une nouvelle
 * offre attend sur le tableau de bord. Au téléphone, elle s'ouvre dans un panneau.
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

async function searchFromProfile(page: Page) {
  await page.goto('/app/offers');
  await expect(page.getByLabel('Poste')).toHaveValue('Développeur backend');
  await page.getByLabel('Lieu').press('Enter');
  await expect(
    page.getByText("5 offres répondent à votre recherche, 1 s'en approche."),
  ).toBeVisible();
}

const offer = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('an offer is read next to the list, then followed', async ({ page }) => {
  await loginAsDemo(page);
  await searchFromProfile(page);

  // La première est déjà ouverte ; une autre s'ouvre au clavier, et le focus suit.
  const reading = (title: string) => page.getByRole('region', { name: title });
  await expect(reading('Développeur backend (H/F)')).toContainText('Vos missions');
  await offer(page, 'Développeur backend senior (H/F)').press('Enter');
  const senior = reading('Développeur backend senior (H/F)');
  await expect(senior.getByRole('heading', { level: 2 })).toBeFocused();
  await expect(page).toHaveURL(/offer=/);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(offer(page, 'Développeur backend senior (H/F)')).toBeFocused();

  // Écartée, elle laisse sa place à la suivante, et se reprend d'un clic.
  await senior.getByRole('button', { name: 'Écarter' }).click();
  await expect(reading('Développeur backend en CDD (H/F)')).toBeVisible();
  await expect(page.getByText(/^4 offres répondent/)).toBeVisible();
  await page.getByRole('button', { name: /^Annuler/ }).click();
  await expect(page.getByText(/^5 offres répondent/)).toBeVisible();

  await offer(page, 'Développeur backend (H/F)').click();
  await reading('Développeur backend (H/F)')
    .getByRole('button', { name: 'Suivre cette offre' })
    .click();
  await reading('Développeur backend (H/F)')
    .getByRole('link', { name: 'Voir ma candidature' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Atelier Nova' })).toBeVisible();
  // Hublot la lit aussitôt, sans un clic.
  await expect(page.getByRole('button', { name: "Relancer l'analyse" })).toBeVisible({
    timeout: 20_000,
  });

  // Le retour retrouve l'offre ouverte, déjà suivie.
  await page.goBack();
  await expect(page.getByText('Suivie', { exact: true })).toBeVisible();
});

test('a new offer waits on the dashboard until it is seen', async ({ page }) => {
  await loginAsDemo(page);
  await searchFromProfile(page);
  // Le lendemain : la dernière recherche a plus de douze heures.
  await page.evaluate(() => {
    const key = 'hublot.mock-db.v1';
    const state = JSON.parse(sessionStorage.getItem(key) ?? '{}') as {
      jobSearches: Record<string, { searched_at: string }>;
    };
    for (const search of Object.values(state.jobSearches))
      search.searched_at = new Date(Date.now() - 13 * 3_600_000).toISOString();
    sessionStorage.setItem(key, JSON.stringify(state));
  });
  await page.goto('/app');
  const priorities = page.getByRole('region', { name: 'Priorités du jour' });
  await expect(priorities).toContainText('Une nouvelle offre vous attend.');
  await priorities.getByRole('link', { name: 'Lire les offres' }).click();

  const row = page.getByRole('listitem').filter({ hasText: 'Comète Énergie' });
  await expect(row).toContainText('Nouvelle');
  await page
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: "Aujourd'hui" })
    .click();
  await expect(priorities).toBeVisible();
  await expect(priorities).not.toContainText('nouvelle offre');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true });

  test('the search folds away and the advert opens in a panel', async ({ page }) => {
    await loginAsDemo(page);
    await searchFromProfile(page);
    await expect(page.getByLabel('Poste')).toHaveCount(0);
    await expect(page.getByText('Développeur backend, Lyon', { exact: true })).toBeVisible();
    // Rien ne dépasse de l'écran.
    const overflow = () =>
      page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(await overflow()).toBe(0);

    await offer(page, 'Développeur backend - Alternance').tap();
    const panel = page.getByRole('dialog', { name: 'Développeur backend - Alternance' });
    await expect(panel.getByRole('heading', { name: 'Votre profil' })).toBeVisible();
    await expect(
      panel.getByRole('link', { name: /^Voir l'annonce sur Welcome to the Jungle/ }),
    ).toBeInViewport();
    await panel.getByRole('button', { name: 'Fermer le panneau' }).tap();
    await expect(panel).toBeHidden();

    await page.getByRole('button', { name: 'Modifier' }).tap();
    await expect(page.getByLabel('Poste')).toHaveValue('Développeur backend');
  });
});

test('a new account is invited to find out about freehire', async ({ page }) => {
  await page.goto('/register');
  await page.getByLabel('Prénom et nom').fill('Camille Durand');
  await page.getByLabel('Adresse e-mail').fill('camille.durand@example.com');
  await page.getByLabel('Mot de passe', { exact: true }).fill('mot-de-passe-solide');
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  for (let step = 0; step < 4; step += 1)
    await page.getByRole('button', { name: 'Continuer' }).click();
  await expect(page.getByRole('link', { name: /^Me renseigner sur freehire/ })).toHaveAttribute(
    'href',
    'https://freehire.me',
  );
  await page.getByRole('button', { name: 'Ouvrir mon tableau de bord' }).click();
  await expect(page).toHaveURL(/\/app$/);

  // La recherche est réservée au premier compte ; une annonce collée se suit quand même.
  await page.goto('/app/offers');
  await expect(
    page.getByRole('heading', { name: "La recherche d'offres n'est pas ouverte à votre compte." }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Coller une annonce' }).click();
  await expect(page.getByRole('dialog', { name: /candidature/i })).toBeVisible();
});
