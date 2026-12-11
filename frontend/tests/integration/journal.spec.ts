/**
 * Journal de bord et mémoire de carrière contre le vrai backend : notes
 * privées (jamais envoyées à l'IA), extraction STAR en mode démo, filtres
 * appliqués par l'API, modification et suppression.
 */
import { api, expect, registerAndOnboard, test } from './helpers';

test('a private note stays away from the AI, a regular one gives a STAR story', async ({
  page,
}) => {
  await registerAndOnboard(page);
  await page
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: 'Journal de bord' })
    .click();

  await page.getByRole('button', { name: 'Écrire ma première note' }).click();
  let editor = page.getByRole('dialog', { name: 'Nouvelle note' });
  await editor.getByLabel('Titre').fill('Négociation confidentielle');
  await editor
    .getByLabel('Note', { exact: true })
    .fill('Le client prépare un rachat : ne rien divulguer.');
  await editor.getByRole('switch', { name: 'Note privée' }).click();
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

  // Une note privée ne part jamais à l'IA : le backend répondrait 403 NOTE_PRIVATE.
  await privateEntry.getByRole('button').click();
  editor = page.getByRole('dialog', { name: 'Modifier la note' });
  await expect(editor.getByRole('button', { name: 'Extraire mes réalisations' })).toBeDisabled();
  await editor.getByRole('button', { name: 'Fermer le panneau' }).click();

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

test('a note is edited, filtered by the API, then deleted', async ({ page }) => {
  await registerAndOnboard(page);
  const note = await api<{ id: string }>(page, 'post', '/api/notes', {
    title: 'Note à modifier',
    content: 'Contenu initial',
    kind: 'general',
  });

  await page.goto('/app/journal');
  const entry = (title: string) => page.getByRole('listitem').filter({ hasText: title });
  await entry('Note à modifier').getByRole('button').first().click();
  const editor = page.getByRole('dialog', { name: 'Modifier la note' });
  await editor.getByLabel('Titre').fill('Note modifiée');
  await editor.getByRole('combobox', { name: 'Type' }).selectOption('work_journal');
  const tags = editor.getByLabel('Étiquettes');
  await tags.fill('postgres');
  await tags.press('Enter');
  await editor.getByRole('switch', { name: 'Note privée' }).click();
  await editor.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(editor).toHaveCount(0);
  expect(await api(page, 'get', `/api/notes/${note.id}`)).toMatchObject({
    title: 'Note modifiée',
    kind: 'work_journal',
    tags: ['postgres'],
    is_private: true,
  });

  // `?kind=` et `?q=` sont appliqués par le backend.
  const filtered = (kind: string) =>
    page.waitForResponse(
      (r) => r.url().includes('/api/notes?') && r.url().includes(`kind=${kind}`),
    );
  let response = filtered('interview_prep');
  await page.getByRole('radio', { name: "Préparation d'entretien" }).click();
  await response;
  await expect(entry('Note modifiée')).toHaveCount(0);
  response = filtered('work_journal');
  await page.getByRole('radio', { name: 'Journal de bord' }).click();
  await response;
  await expect(entry('Note modifiée')).toBeVisible();
  await page.getByRole('radio', { name: 'Toutes' }).click();
  const search = page.getByRole('searchbox', { name: 'Rechercher dans le journal' });
  await search.fill('introuvable-xyz');
  await expect(entry('Note modifiée')).toHaveCount(0);
  await search.fill('modifiée');
  await expect(entry('Note modifiée')).toBeVisible();

  await entry('Note modifiée').getByRole('button').first().click();
  await page
    .getByRole('dialog', { name: 'Modifier la note' })
    .getByRole('button', { name: 'Supprimer', exact: true })
    .click();
  await page
    .getByRole('dialog', { name: 'Supprimer cette note ?' })
    .getByRole('button', { name: 'Supprimer la note' })
    .click();
  await expect(entry('Note modifiée')).toHaveCount(0);
  expect((await api<{ total: number }>(page, 'get', '/api/notes')).total).toBe(0);
});

test('a career memory story is written, found, edited and deleted', async ({ page }) => {
  await registerAndOnboard(page);
  await page.goto('/app/memory');
  await page.getByRole('button', { name: 'Ajouter une réalisation' }).click();
  const drawer = page.getByRole('dialog', { name: 'Nouvelle réalisation' });
  await drawer.getByLabel('Titre').fill('Migration sans interruption');
  await drawer.getByLabel('Situation').fill('La base clients saturait.');
  await drawer.getByLabel('Tâche').fill('Migrer sans couper le service.');
  await drawer.getByLabel('Action').fill('Réplication logique puis bascule.');
  await drawer.getByLabel('Résultat').fill('Aucune minute d’interruption.');
  const skills = drawer.getByLabel('Compétences mobilisées');
  await skills.fill('PostgreSQL');
  await skills.press('Enter');
  await drawer.getByRole('button', { name: 'Ajouter à ma mémoire' }).click();
  await expect(page.getByRole('heading', { name: 'Migration sans interruption' })).toBeVisible();
  const stories = await api<{ items: { id: string; skills: string[] }[] }>(
    page,
    'get',
    '/api/stories',
  );
  expect(stories.items.map((s) => s.skills)).toEqual([['PostgreSQL']]);

  const search = page.getByRole('searchbox', { name: 'Rechercher une réalisation' });
  await search.fill('introuvable-xyz');
  await expect(page.getByRole('heading', { name: 'Migration sans interruption' })).toHaveCount(0);
  await search.fill('Migration');
  await expect(page.getByRole('heading', { name: 'Migration sans interruption' })).toBeVisible();

  await page
    .getByRole('button', { name: 'Modifier la réalisation « Migration sans interruption »' })
    .click();
  const editor = page.getByRole('dialog', { name: 'Modifier la réalisation' });
  await editor.getByLabel('Titre').fill('Migration à chaud');
  await editor.getByRole('button', { name: /Enregistrer/ }).click();
  await expect(page.getByRole('heading', { name: 'Migration à chaud' })).toBeVisible();
  expect(await api(page, 'get', `/api/stories/${stories.items[0]?.id}`)).toMatchObject({
    title: 'Migration à chaud',
  });

  await page.getByRole('button', { name: 'Modifier la réalisation « Migration à chaud »' }).click();
  await page
    .getByRole('dialog', { name: 'Modifier la réalisation' })
    .getByRole('button', { name: 'Supprimer', exact: true })
    .click();
  await page
    .getByRole('dialog', { name: 'Supprimer cette réalisation ?' })
    .getByRole('button', { name: 'Supprimer la réalisation' })
    .click();
  await expect(page.getByRole('heading', { name: 'Migration à chaud' })).toHaveCount(0);
  expect((await api<{ total: number }>(page, 'get', '/api/stories')).total).toBe(0);
});
