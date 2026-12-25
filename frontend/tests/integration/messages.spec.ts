/**
 * Messages prêts à envoyer, contre le vrai backend : le mode démo écrit la lettre
 * dans la langue de l'annonce, les corrections et les versions sont gardées par
 * l'API, et une note privée n'y apparaît jamais.
 */
import { api, expect, registerAndOnboard, test } from './helpers';

interface Message {
  id: string;
  kind: string;
  subject: string | null;
  body: string;
}

const OFFER =
  'You will build our tracking API with Rust. We work with small teams, and you own what you ship.';

test('a letter follows the offer, and the API keeps every version', async ({ page }) => {
  await registerAndOnboard(page, { name: 'Lou Bernard' });
  const { id } = await api<{ id: string }>(page, 'post', '/api/applications', {
    company: 'Nordlys',
    job_title: 'Backend engineer',
    offer_text: OFFER,
  });
  // Une réalisation tirée d'une note devenue privée ne sert plus d'exemple.
  const note = await api<{ id: string }>(page, 'post', '/api/notes', {
    title: 'Projet confidentiel',
    content:
      "J'ai repris le déploiement d'un client. J'étais chargée du calendrier. J'ai automatisé " +
      'chaque étape. Le déploiement prend dix minutes.',
    kind: 'work_journal',
  });
  await api(page, 'post', `/api/notes/${note.id}/extract-stories`);
  await api(page, 'patch', `/api/notes/${note.id}`, { is_private: true });
  const saved = async () =>
    (await api<{ items: Message[] }>(page, 'get', `/api/applications/${id}/messages`)).items;

  await page.goto(`/app/applications/${id}`);
  const messages = page.getByRole('region', { name: 'Messages' });
  await expect(messages.getByText(/^Candidature à envoyer/)).toBeVisible();
  expect(await saved()).toHaveLength(0);
  await messages.getByRole('button', { name: 'Écrire ma lettre' }).click();
  const drawer = page.getByRole('dialog', { name: 'Lettre de motivation' });
  const letter = drawer.getByRole('textbox', { name: 'Message' });
  await expect(letter).toHaveValue(/^Hello,\n\n[\s\S]*Kind regards,\nLou Bernard$/);
  await expect(drawer.getByLabel('Objet')).toHaveValue(
    'Application for the Backend engineer position',
  );
  await expect(letter).not.toHaveValue(/dix minutes/);

  await letter.fill('Hello Claire,\n\nHere is my own version.');
  await expect.poll(async () => (await saved())[0]?.body).toMatch(/my own version\.$/);

  await drawer.getByLabel('Une autre version').fill('Plus court');
  await drawer.getByLabel('Une autre version').press('Enter');
  const version = drawer.getByRole('combobox', { name: 'Version' });
  await expect(version).toBeVisible();
  expect(await saved()).toHaveLength(2);

  // Les versions survivent au rechargement, corrections comprises.
  await page.reload();
  await messages.getByRole('button', { name: 'Ouvrir ma lettre' }).click();
  await version.selectOption({ index: 1 });
  await expect(letter).toHaveValue(/my own version\.$/);

  await drawer.getByRole('button', { name: 'Supprimer ce message' }).click();
  await page.getByRole('button', { name: 'Supprimer le message' }).click();
  await expect(version).toBeHidden();
  expect(await saved()).toHaveLength(1);
});
