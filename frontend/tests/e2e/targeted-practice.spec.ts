/**
 * S'entraîner sur une compétence, contre l'API simulée : du suivi à la salle
 * d'entretien, puis du bilan au profil. Au téléphone, la compétence d'où vient
 * la personne se voit sans défiler.
 */
import { expect, type Page, test } from '@playwright/test';
import { answerInWriting } from './helpers';

const PRECISE =
  "Chez Acme, la situation était tendue : la mise en production prenait 2 heures. J'ai automatisé les vérifications et formé l'équipe. Résultat : 10 minutes, et plus un seul échec en 6 mois.";

async function loginAsDemo(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/login');
  await page.getByLabel('Adresse e-mail').fill('alex@example.com');
  await page.getByLabel('Mot de passe', { exact: true }).fill('hublot-demo');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(/\/app$/);
}

test('a skill is practised in an interview, then joins the profile', async ({ page }) => {
  await loginAsDemo(page);
  await page.goto('/app/skills');
  await page.getByRole('button', { name: 'Commencer' }).click();
  await expect(page.getByRole('heading', { name: /En cours.*Kubernetes/ })).toBeVisible();
  await page.getByRole('link', { name: "M'entraîner" }).click();

  const prep = page.getByRole('dialog', { name: 'Préparer une simulation' });
  await expect(prep.getByRole('checkbox', { name: 'Kubernetes' })).toBeChecked();
  await expect(prep.getByRole('radio', { name: /Entretien mixte/ })).toBeChecked();
  await prep.getByLabel('Nombre de questions').fill('3');
  await prep.getByRole('radio', { name: /Par écrit/ }).check();
  await prep.getByRole('button', { name: 'Entrer dans la salle' }).click();

  await expect(page.getByText('Au programme : Kubernetes.')).toBeVisible();
  await page.getByRole('button', { name: "Commencer l'entretien" }).click();
  await answerInWriting(page, PRECISE);
  await expect(page.getByText(/Parlons de la compétence Kubernetes/)).toBeVisible();
  await answerInWriting(page, PRECISE);
  await expect(page.getByText(/à quoi vous servirait la compétence Kubernetes/)).toBeVisible();
  await answerInWriting(page, PRECISE);

  await expect(page).toHaveURL(/\/results$/, { timeout: 15_000 });
  const section = page.getByRole('region', { name: 'Compétences travaillées' });
  await expect(section.getByText(/Vos exemples prouvent la compétence Kubernetes/)).toBeVisible();
  await section.getByRole('button', { name: /Marquer acquise/ }).click();
  await expect(page.getByText('Kubernetes rejoint votre profil.')).toBeVisible();
  await expect(section.getByText('Acquise')).toBeFocused();

  // La même note attend dans la fiche de la compétence.
  await section.getByRole('link', { name: 'Kubernetes' }).click();
  const sheet = page.getByRole('dialog', { name: 'Kubernetes' });
  await expect(sheet.getByText(/^Première note, aujourd.hui$/)).toBeVisible();
  await expect(sheet.getByText('Elle est dans votre profil.')).toBeHidden();
  await expect(sheet.getByRole('combobox', { name: 'Statut' })).toHaveValue('acquired');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true });

  test('the skill the person comes from is seen first, without overflow', async ({ page }) => {
    await loginAsDemo(page);
    await page.goto('/app/interviews?skill=Kubernetes');
    const prep = page.getByRole('dialog', { name: 'Préparer une simulation' });
    const chip = prep.getByRole('checkbox', { name: 'Kubernetes' });
    await expect(chip).toBeChecked();
    await expect(chip).toBeInViewport({ ratio: 1 });
    await prep.getByRole('button', { name: /de plus$/ }).tap();
    await prep.getByRole('checkbox', { name: 'Rust' }).tap();
    await expect(prep.getByRole('checkbox', { name: 'Rust' })).toBeChecked();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBe(0);
  });
});
