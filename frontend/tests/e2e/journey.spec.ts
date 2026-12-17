/**
 * Parcours principal, contre l'API simulée (MSW) : inscription, onboarding,
 * candidatures (kanban), journal de bord avec note privée.
 * Chaque test démarre dans un contexte de navigateur neuf, donc une base vide
 * de toute session.
 */
import { expect, type Page, test } from '@playwright/test';

async function registerAndOnboard(page: Page, name = 'Camille Durand') {
  await page.goto('/register');
  await page.getByLabel('Prénom et nom').fill(name);
  await page.getByLabel('Adresse e-mail').fill('camille.durand@example.com');
  await page.getByLabel('Mot de passe', { exact: true }).fill('mot-de-passe-solide');
  await page.getByRole('button', { name: 'Créer mon compte' }).click();

  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bienvenue sur Hublot.');
  await page.getByLabel(/En recherche d'emploi/).check();
  await page.getByRole('button', { name: 'Continuer' }).click();

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Quel est votre cap ?');
  await page.getByLabel('CDI', { exact: true }).check();
  await page.getByLabel(/Poste visé/).fill('Chargée de communication');
  await page.getByLabel(/Localisation/).fill('Nantes');
  await page.getByRole('button', { name: 'Continuer' }).click();

  await expect(page.getByRole('heading', { level: 1 })).toHaveText("D'où partez-vous ?");
  const skills = page.getByLabel('Compétences');
  await skills.fill('Rédaction');
  await skills.press('Enter');
  await page.getByRole('button', { name: 'Continuer' }).click();

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ajoutez votre clé Gemini.');
  await page.getByRole('button', { name: 'Continuer' }).click();

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    `Tout est prêt, ${name.split(' ')[0]}.`,
  );
  await page.getByRole('button', { name: 'Ouvrir mon tableau de bord' }).click();
  await expect(page).toHaveURL(/\/app$/);
}

test('registration and onboarding lead to a personalised dashboard', async ({ page }) => {
  await registerAndOnboard(page);

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Bon(jour|soir) Camille\.$/);
  await expect(
    page.getByText('Votre cap : chargée de communication en CDI, Nantes.'),
  ).toBeVisible();
  await expect(
    page.getByText('Ajoutez votre première candidature pour suivre chaque étape.'),
  ).toBeVisible();
});

test('an application is created, then moved with the keyboard and by drag and drop', async ({
  page,
}) => {
  await registerAndOnboard(page);
  await page
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: 'Candidatures' })
    .click();

  await expect(page.getByText('Ajoutez votre première candidature.')).toBeVisible();
  await page.getByRole('button', { name: 'Ajouter une candidature' }).first().click();
  const drawer = page.getByRole('dialog', { name: 'Nouvelle candidature' });
  await drawer.getByLabel(/Entreprise/).fill('Studio Nacre');
  await drawer.getByLabel(/Intitulé du poste/).fill('Chargée de communication');
  await drawer.getByRole('button', { name: 'Ajouter la candidature' }).click();
  await expect(page.getByRole('status').getByText('Candidature ajoutée.')).toBeVisible();

  const column = (title: string) =>
    page.locator('section', { has: page.getByRole('heading', { name: title }) });
  await expect(column('À postuler').getByRole('link', { name: 'Studio Nacre' })).toBeVisible();

  // Alternative au clavier : le sélecteur de statut de la carte.
  await page.getByLabel('Statut de la candidature Studio Nacre').selectOption('applied');
  await expect(column('Envoyées').getByRole('link', { name: 'Studio Nacre' })).toBeVisible();
  await expect(column('Envoyées').getByText('Relance la semaine prochaine')).toBeVisible();

  // Glisser-déposer vers « En entretien ».
  await column('Envoyées')
    .getByRole('listitem')
    .filter({ hasText: 'Studio Nacre' })
    .dragTo(column('En entretien'));
  await expect(column('En entretien').getByRole('link', { name: 'Studio Nacre' })).toBeVisible();

  await column('En entretien').getByRole('link', { name: 'Studio Nacre' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Studio Nacre');
  await expect(page.getByLabel('Statut')).toHaveValue('interview');
});

test('a private note and a regular note are added to the logbook', async ({ page }) => {
  await registerAndOnboard(page);
  await page
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: 'Journal de bord' })
    .click();

  await expect(page.getByText('Votre journal de bord est vide.')).toBeVisible();
  await page.getByRole('button', { name: 'Écrire ma première note' }).click();
  let editor = page.getByRole('dialog', { name: 'Nouvelle note' });
  await editor.getByLabel('Titre').fill('Négociation confidentielle');
  await editor
    .getByLabel('Note', { exact: true })
    .fill('Le client prépare un rachat : ne rien divulguer.');
  await editor.getByRole('switch', { name: 'Note privée' }).click();
  await expect(editor.getByText(/Jamais envoyée à l'IA : cette note reste exclue/)).toBeVisible();
  await editor.getByRole('button', { name: 'Ajouter au journal' }).click();

  const privateEntry = page.getByRole('listitem').filter({ hasText: 'Négociation confidentielle' });
  await expect(privateEntry.getByText('Privée')).toBeVisible();

  await page.getByRole('button', { name: 'Nouvelle note' }).click();
  editor = page.getByRole('dialog', { name: 'Nouvelle note' });
  await editor.getByLabel('Titre').fill('Lancement de la campagne');
  await editor
    .getByLabel('Note', { exact: true })
    .fill(
      "La campagne d'automne prenait du retard. J'étais chargée de la coordination. J'ai réorganisé le planning avec l'équipe. La campagne est sortie à temps et a doublé les inscriptions.",
    );
  await editor.getByRole('button', { name: 'Ajouter au journal' }).click();

  const regularEntry = page.getByRole('listitem').filter({ hasText: 'Lancement de la campagne' });
  await expect(regularEntry).toBeVisible();
  await expect(regularEntry.getByText('Privée')).toHaveCount(0);

  // La note privée ne peut pas être envoyée à l'IA.
  await privateEntry.getByRole('button').click();
  editor = page.getByRole('dialog', { name: 'Modifier la note' });
  await expect(editor.getByRole('button', { name: 'Extraire mes réalisations' })).toBeDisabled();
  await expect(
    editor.getByText("Cette note est privée : elle n'est jamais envoyée à l'IA."),
  ).toBeVisible();
  await editor.getByRole('button', { name: 'Fermer le panneau' }).click();

  // La note normale donne une réalisation STAR, visible dans la mémoire de carrière.
  await regularEntry.getByRole('button').click();
  editor = page.getByRole('dialog', { name: 'Modifier la note' });
  await editor.getByRole('button', { name: 'Extraire mes réalisations' }).click();
  await expect(
    editor.getByText('1 réalisation ajoutée à votre mémoire de carrière :'),
  ).toBeVisible();
  await editor.getByRole('link', { name: 'Ouvrir la mémoire de carrière' }).click();

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mémoire de carrière');
  await expect(page.getByRole('heading', { name: 'Lancement de la campagne' })).toBeVisible();
});
