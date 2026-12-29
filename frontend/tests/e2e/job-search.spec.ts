/**
 * Offres, contre l'API simulée. Sur ordinateur, l'annonce se lit à côté de la
 * liste, au clavier comme à la souris, et devient une candidature. Plusieurs recherches
 * se gardent, chacune avec ses sites. Une nouvelle offre attend dans la cloche et sur
 * le tableau de bord. Au téléphone, elle s'ouvre dans un panneau.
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

/** Le lendemain : les recherches ont plus de douze heures, et le serveur a cherché. */
async function sleepOnIt(page: Page) {
  await page.evaluate(() => {
    const key = 'hublot.mock-db.v1';
    const state = JSON.parse(sessionStorage.getItem(key) ?? '{}') as {
      savedSearches: { searched_at: string }[];
    };
    for (const search of state.savedSearches)
      search.searched_at = new Date(Date.now() - 13 * 3_600_000).toISOString();
    sessionStorage.setItem(key, JSON.stringify(state));
  });
}

test('a new offer waits in the bell and on the dashboard until it is seen', async ({ page }) => {
  await loginAsDemo(page);
  await searchFromProfile(page);
  await sleepOnIt(page);
  await page.goto('/app');
  const priorities = page.getByRole('region', { name: 'Priorités du jour' });
  await expect(priorities).toContainText('Une nouvelle offre vous attend.');
  await page.getByRole('button', { name: 'Notifications, une non lue' }).click();
  const bell = page.getByRole('dialog', { name: 'Notifications' });
  await expect(bell).toContainText('Développeur backend expérimenté chez Comète Énergie, à 5 km.');
  await bell.getByRole('link').click();

  await expect(bell).toBeHidden();
  await expect(page).toHaveURL(/\/app\/offers\?search=/);
  const row = page.getByRole('listitem').filter({ hasText: 'Comète Énergie' });
  await expect(row).toContainText('Nouvelle');
  await expect(page.getByRole('button', { name: 'Notifications', exact: true })).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: "Aujourd'hui" })
    .click();
  await expect(priorities).toBeVisible();
  await expect(priorities).not.toContainText('nouvelle offre');
});

test('several searches live side by side, each with its sites', async ({ page }) => {
  await loginAsDemo(page);
  await searchFromProfile(page);
  const searches = page.getByRole('navigation', { name: 'Mes recherches' });
  const search = (name: RegExp) => searches.getByRole('link', { name });

  await search(/^Ajouter/).click();
  await expect(page.getByLabel('Poste')).toBeFocused();
  await page.keyboard.type('Comptable');
  await page.getByLabel('Contrat').selectOption('CDI');
  await page.getByRole('button', { name: 'Chercher' }).click();
  await expect(page.getByText('3 offres répondent à votre recherche.')).toBeVisible();
  await expect(search(/^Comptable/)).toHaveAttribute('aria-current', 'page');

  // La liste suit le choix tout de suite, puis la recherche.
  await page.getByRole('button', { name: 'Tous les sites' }).click();
  await page.getByRole('checkbox', { name: /^LinkedIn/ }).check();
  await expect(page.getByText('Banque Horizon')).toHaveCount(0);
  await expect(page.getByText('Une offre répond à votre recherche.')).toBeVisible();
  await expect(search(/^Comptable/)).toContainText('LinkedIn');

  // D'une recherche à l'autre en un clic, et retour avec le navigateur.
  await search(/^Développeur backend/).click();
  await expect(page.getByText(/^5 offres répondent/)).toBeVisible();
  await page.goBack();
  await expect(page.getByText('Une offre répond à votre recherche.')).toBeVisible();

  await page.getByRole('button', { name: 'Modifier « Comptable »' }).click();
  await expect(page.getByLabel('Poste')).toBeFocused();
  await page.getByLabel(/^Nom/).fill('Mon cap');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(search(/^Mon cap/)).toBeVisible();
  await page.getByRole('button', { name: 'Modifier « Mon cap »' }).click();
  await page.getByRole('button', { name: 'Supprimer' }).click();
  await page.getByRole('button', { name: 'Supprimer la recherche' }).click();
  await expect(search(/^Développeur backend/)).toHaveAttribute('aria-current', 'page');
  await expect(search(/^Mon cap/)).toHaveCount(0);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true });

  test('the search folds away and the advert opens in a panel', async ({ page }) => {
    await loginAsDemo(page);
    await searchFromProfile(page);
    await expect(page.getByLabel('Poste')).toHaveCount(0);
    const bar = page.getByRole('button', {
      name: 'Mes recherches : Développeur backend, Lyon, 30 km',
    });
    await expect(bar).toHaveAttribute('aria-expanded', 'false');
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

    await bar.tap();
    expect(await overflow()).toBe(0);
    await page.getByRole('button', { name: /^Modifier/ }).tap();
    await expect(page.getByLabel('Poste')).toHaveValue('Développeur backend');
    expect(await overflow()).toBe(0);
    await page.getByRole('button', { name: 'Annuler' }).tap();
    await expect(bar).toBeFocused();
  });

  test('the bell opens under the bar, and closes with a tap elsewhere', async ({ page }) => {
    await loginAsDemo(page);
    await searchFromProfile(page);
    await sleepOnIt(page);
    await page.goto('/app');
    await page.getByRole('button', { name: /^Notifications/ }).tap();
    const bell = page.getByRole('dialog', { name: 'Notifications' });
    await expect(bell.getByRole('link')).toBeInViewport({ ratio: 0.99 });
    await page.touchscreen.tap(180, 700);
    await expect(bell).toBeHidden();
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
