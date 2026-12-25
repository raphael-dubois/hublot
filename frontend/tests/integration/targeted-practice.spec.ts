/**
 * S'entraîner sur une compétence contre le vrai backend : des réponses vagues
 * invitent à recommencer, des réponses précises mènent au profil, et l'API garde
 * la dernière note et la meilleure.
 */
import type { Page } from '@playwright/test';
import { answerInWriting, api, expect, registerAndOnboard, test } from './helpers';

const PRECISE =
  "Par exemple, chez Acme, notre mise en production prenait 2 heures et échouait une fois sur trois. J'ai décrit les services, automatisé les vérifications et formé l'équipe. En un mois, elle prenait 10 minutes et nous n'avons plus eu un seul échec, ce qui nous a permis de livrer chaque jour.";

interface Skill {
  key: string;
  status: string;
  in_profile: boolean;
  practice: { count: number; last_score: number; best_score: number } | null;
}

const kubernetes = async (page: Page) =>
  (await api<{ items: Skill[] }>(page, 'get', '/api/skills')).items.find(
    (skill) => skill.key === 'kubernetes',
  );

/** Depuis la préparation ouverte sur Kubernetes, mène la simulation au bilan. */
async function practise(page: Page, text: string) {
  const prep = page.getByRole('dialog', { name: 'Préparer une simulation' });
  await expect(prep.getByRole('checkbox', { name: 'Kubernetes' })).toBeChecked();
  await prep.getByLabel('Nombre de questions').fill('3');
  await prep.getByRole('radio', { name: /Par écrit/ }).check();
  await prep.getByRole('button', { name: 'Entrer dans la salle' }).click();
  await page.getByRole('button', { name: "Commencer l'entretien" }).click();
  for (const question of [/^«.Bonjour/, /Parlons de la compétence Kubernetes/, /À ce poste/]) {
    await expect(page.getByText(question)).toBeVisible();
    await answerInWriting(page, text);
  }
  await expect(page).toHaveURL(/\/results$/, { timeout: 15_000 });
  return page.getByRole('region', { name: 'Compétences travaillées' });
}

test('a skill is practised until it can join the profile', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerAndOnboard(page);
  await api(page, 'post', '/api/skills', { name: 'Kubernetes', status: 'learning' });
  await page.goto('/app/skills');
  await page.getByRole('link', { name: "M'entraîner" }).click();

  const first = await practise(page, 'Oui, un peu.');
  await expect(first.getByText(/Préparez une situation vécue/)).toBeVisible();
  expect((await kubernetes(page))?.practice).toMatchObject({ count: 1 });
  await first.getByRole('link', { name: /M'entraîner encore/ }).click();

  const second = await practise(page, PRECISE);
  await second.getByRole('button', { name: /Marquer acquise/ }).click();
  await expect(page.getByText('Kubernetes rejoint votre profil.')).toBeVisible();
  const skill = await kubernetes(page);
  expect(skill).toMatchObject({ status: 'acquired', in_profile: true });
  expect(skill?.practice?.count).toBe(2);
  expect(skill?.practice?.last_score).toBe(skill?.practice?.best_score);

  await page
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: 'Compétences' })
    .click();
  await page.getByRole('link', { name: 'Kubernetes', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Kubernetes' });
  await expect(sheet.getByText(/^Votre meilleure note, aujourd.hui$/)).toBeVisible();
  await expect(sheet.getByText('2 entraînements')).toBeVisible();
});
