/**
 * Compétences, contre l'API simulée : l'annonce de démonstration est lue sans un
 * clic, puis une compétence est commencée, planifiée, cochée et acquise. Une
 * lecture automatique ne dérange jamais la saisie, et se coupe d'un geste.
 */
import { expect, type Page, test } from '@playwright/test';

async function loginAsDemo(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Adresse e-mail').fill('alex@example.com');
  await page.getByLabel('Mot de passe', { exact: true }).fill('hublot-demo');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(/\/app$/);
}

async function openFromMenu(page: Page, name: string) {
  await page
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name })
    .click();
}

const analyzed = (page: Page) =>
  page.waitForResponse((response) => response.url().endsWith('/analyze'));

test('a skill goes from an offer read by itself to the profile', async ({ page }) => {
  await loginAsDemo(page);
  await openFromMenu(page, 'Compétences');
  await expect(
    page.getByRole('heading', { name: /À travailler d'abord.*Kubernetes/ }),
  ).toBeVisible();
  await expect(page.getByText("Votre annonce l'exige.")).toBeVisible();

  await page.getByRole('button', { name: 'Commencer' }).click();
  await expect(page.getByRole('heading', { name: /En cours.*Kubernetes/ })).toBeFocused();
  await expect(page.getByText('Hublot AI écrit votre plan…')).toBeVisible();
  const steps = page.getByRole('checkbox');
  await expect(steps).toHaveCount(5);
  for (const step of await steps.all()) await step.click();
  await page.getByRole('button', { name: 'Marquer acquise' }).click();
  await expect(page.getByText('Kubernetes rejoint votre profil.')).toBeVisible();
  await expect(
    page.getByRole('list', { name: 'Compétences acquises' }).getByText('Kubernetes'),
  ).toBeVisible();

  // L'analyse date d'avant : la fiche de la candidature montre l'état d'aujourd'hui.
  await openFromMenu(page, 'Candidatures');
  await page.getByRole('link', { name: 'Océane Logistique' }).click();
  await expect(
    page.getByRole('list', { name: 'Vous les avez' }).getByRole('link', { name: 'Kubernetes' }),
  ).toBeVisible();
});

test('an analysis that arrives does not disturb what the person is typing', async ({ page }) => {
  await loginAsDemo(page);
  await openFromMenu(page, 'Candidatures');
  await page.getByRole('link', { name: 'Océane Logistique' }).click();
  await expect(page.getByRole('button', { name: "Relancer l'analyse" })).toBeVisible();

  // Une annonce modifiée est relue toute seule…
  const drawer = page.getByRole('dialog', { name: 'Modifier la candidature' });
  await page.getByRole('button', { name: 'Modifier', exact: true }).click();
  await drawer.getByLabel("Texte de l'offre").fill('Rust, Kubernetes et Python.');
  const reading = analyzed(page);
  await drawer.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('Hublot AI lit cette annonce…')).toBeVisible();

  // …pendant que la personne écrit ailleurs.
  await page.getByRole('button', { name: 'Modifier', exact: true }).click();
  const notes = drawer.getByLabel('Notes');
  await notes.fill('Rappeler Claire');
  await reading;
  await expect(page.getByRole('list', { name: 'À développer' })).toContainText('Python');
  await expect(notes).toBeFocused();
  await expect(notes).toHaveValue('Rappeler Claire');
});

test('nothing goes to the AI once the automatic reading is off', async ({ page }) => {
  await loginAsDemo(page);
  await openFromMenu(page, 'Compétences');
  await expect(page.getByRole('heading', { name: /À travailler d'abord/ })).toBeVisible();

  await page.goto('/app/settings?section=ai');
  await page.getByRole('switch', { name: 'IA automatique' }).click();
  await expect(page.getByText('Rien ne part chez Google sans votre clic.')).toBeVisible();

  let sent = 0;
  page.on('request', (request) => {
    if (request.url().endsWith('/analyze')) sent += 1;
  });
  await page.goto('/app/applications?new=1');
  const drawer = page.getByRole('dialog', { name: 'Nouvelle candidature' });
  await drawer.getByLabel(/Entreprise/).fill('Studio Nacre');
  await drawer.getByLabel(/Intitulé du poste/).fill('Développeuse plateforme');
  await drawer.getByLabel("Texte de l'offre").fill('AWS et Kubernetes.');
  await drawer.getByRole('button', { name: 'Ajouter la candidature' }).click();
  await expect(page.getByRole('status').getByText('Candidature ajoutée.')).toBeVisible();

  await openFromMenu(page, 'Compétences');
  await expect(
    page.getByText('Il reste une annonce à lire pour compléter ce classement.'),
  ).toBeVisible();
  // Assez longtemps pour qu'une lecture automatique soit partie.
  await page.waitForTimeout(1_500);
  expect(sent).toBe(0);

  await page.getByRole('button', { name: 'Lire maintenant' }).click();
  await expect(page.getByRole('link', { name: 'AWS' })).toBeVisible();
  expect(sent).toBe(1);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true });

  test('a row opens its sheet, and the page stays where it was', async ({ page }) => {
    await loginAsDemo(page);
    await page.goto('/app/skills');
    await expect(page.getByRole('heading', { name: /À travailler d'abord/ })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBe(0);

    const chip = page.getByRole('link', { name: 'Rust' });
    await chip.scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => window.scrollY);
    expect(before).toBeGreaterThan(0);
    await chip.tap();
    const sheet = page.getByRole('dialog', { name: 'Rust' });
    await expect(sheet.getByText('Elle est dans votre profil.')).toBeVisible();
    await sheet.getByRole('button', { name: 'Fermer le panneau' }).tap();
    await expect(sheet).toHaveCount(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
  });
});
