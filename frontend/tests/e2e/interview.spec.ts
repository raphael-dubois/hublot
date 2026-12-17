/**
 * Simulation d'entretien en mode écrit, de la préparation jusqu'aux résultats
 * (API simulée). Le même test produit les captures de la salle et du bilan.
 * L'orbe du recruteur suit le déroulé : elle parle, écoute, réfléchit, puis
 * pose sa coche quand le bilan est prêt (`data-state`).
 */
import { expect, type Locator, type Page, test } from '@playwright/test';
import { captureForReadme } from './helpers';

/** L'orbe du recruteur, reconnue à sa variante (une par heure du jour). */
function recruiterOrb(page: Page, variant: string): Locator {
  return page.locator(`svg[data-state][data-variant="${variant}"]`);
}

async function loginAsDemo(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/login');
  await page.getByLabel('Adresse e-mail').fill('alex@example.com');
  await page.getByLabel('Mot de passe', { exact: true }).fill('hublot-demo');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(/\/app$/);
}

/** Passe la lecture de la question si elle est en cours, puis répond par écrit. */
async function answerInWriting(page: Page, text: string) {
  const answer = page.getByLabel('Votre réponse écrite');
  const skip = page.getByRole('button', { name: 'Passer' });
  // La lecture peut finir entre le moment où « Passer » est vu et le clic :
  // on réessaie jusqu'à ce que le champ de réponse soit là.
  await expect(async () => {
    if (await skip.isVisible()) await skip.click({ timeout: 1_000 });
    await expect(answer).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
  await answer.fill(text);
  await page.getByRole('button', { name: 'Envoyer ma réponse' }).click();
}

test('a written mock interview goes from preparation to results', async ({ page }) => {
  await loginAsDemo(page);
  await page
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: 'Entretiens' })
    .click();
  await page.getByRole('button', { name: 'Préparer une simulation' }).click();

  const prep = page.getByRole('dialog', { name: 'Préparer une simulation' });
  await prep.getByLabel('Nombre de questions').fill('3');
  await prep
    .getByLabel('Candidature liée')
    .selectOption({ label: 'Océane Logistique, Développeur backend Rust' });
  await expect(prep.getByText('Vous préparez le 3ᵉ tour.')).toBeVisible();
  await prep.getByRole('radio', { name: /Par écrit/ }).check();
  await prep.getByRole('button', { name: 'Entrer dans la salle' }).click();

  await expect(page).toHaveURL(/\/app\/interviews\/[0-9a-f-]+$/);
  await expect(page.getByRole('heading', { name: 'Entretien RH avec Claire' })).toBeVisible();
  await expect(page.getByText('Vous préparez le 3ᵉ tour.')).toBeVisible();
  // Claire (entretien RH) a l'orbe du matin ; mouvement réduit : rien ne bouge.
  const orb = recruiterOrb(page, 'morning');
  await expect(orb).toHaveAttribute('data-state', 'idle');
  await expect(orb).toHaveAttribute('data-motion', 'still');
  await page.getByRole('button', { name: "Commencer l'entretien" }).click();
  await expect(page.getByText('Question 1 sur 3')).toBeVisible();
  await expect(page.getByText(/Bonjour Alex, pouvez-vous vous présenter/)).toBeVisible();
  // Après la question : à vous, l'orbe attend.
  await expect(page.getByLabel('Votre réponse écrite')).toBeVisible({ timeout: 30_000 });
  await expect(orb).toHaveAttribute('data-state', 'idle');
  await expect(page.getByText('À vous', { exact: true })).toBeVisible();
  await captureForReadme(page, 'screenshot-interview-room.png');

  await answerInWriting(
    page,
    "Je suis développeur backend junior. Lors de mon stage chez Acme, j'ai réduit le temps de réponse d'une API de 2 secondes à 200 ms grâce à des index PostgreSQL.",
  );
  await expect(page.getByText('Question 2 sur 3')).toBeVisible();
  await answerInWriting(
    page,
    "Le suivi de flotte me passionne et votre stack Rust correspond à ce que j'ai pratiqué ; j'ai envie de contribuer à vos API dès le premier mois.",
  );
  await expect(page.getByText('Question 3 sur 3')).toBeVisible();
  await answerInWriting(
    page,
    "Dans une équipe de cinq, un désaccord sur l'architecture bloquait le projet. J'ai organisé un atelier, comparé deux options chiffrées, et nous avons livré à temps.",
  );

  await expect(page.getByText('Claire délibère…')).toBeVisible();
  await expect(orb).toHaveAttribute('data-state', 'thinking');
  await expect(page.getByText('Votre bilan est prêt.')).toBeVisible({ timeout: 15_000 });
  await expect(orb).toHaveAttribute('data-state', 'done');
  await expect(page).toHaveURL(/\/results$/, { timeout: 15_000 });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bilan : entretien RH');
  await expect(page.getByRole('img', { name: /Score global : \d+ sur 100/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Critère par critère' })).toBeVisible();

  await page.evaluate(() => window.scrollTo(0, 0));
  await captureForReadme(page, 'screenshot-interview-results.png');

  const firstQuestion = page.getByRole('group').filter({ hasText: 'Question 1' }).first();
  await firstQuestion.locator('summary').click();
  await expect(firstQuestion.getByText('Réponse suggérée')).toBeVisible();

  await page.getByRole('button', { name: 'Enregistrer ce bilan dans mon journal' }).click();
  await expect(
    page.getByRole('button', { name: 'Bilan enregistré dans le journal' }),
  ).toBeDisabled();
});

test.describe('voice answers', () => {
  // Micro factice de Chromium (voir playwright.config.ts) : un signal audio sans matériel.
  test.use({ permissions: ['microphone'] });

  // Sur macOS, le navigateur de test n'a pas l'autorisation système du micro : la
  // capture reste bloquée. Le test tourne là où elle fonctionne (CI Linux).
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    const canCapture = await page.evaluate(async () => {
      const timeout = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 3000));
      const capture = navigator.mediaDevices
        .getUserMedia({ audio: true })
        .then((stream) => {
          stream.getTracks().forEach((track) => track.stop());
          return true;
        })
        .catch(() => false);
      return Promise.race([capture, timeout]);
    });
    test.skip(!canCapture, 'Capture micro indisponible dans ce navigateur de test');
  });

  test('a spoken answer is recorded as WAV, sent, then the interview is stopped early', async ({
    page,
  }) => {
    await loginAsDemo(page);
    await page.goto('/app/interviews?kind=technical');

    const prep = page.getByRole('dialog', { name: 'Préparer une simulation' });
    await expect(prep.getByRole('radio', { name: /Entretien technique/ })).toBeChecked();
    await prep.getByRole('button', { name: 'Tester mon micro' }).click();
    await expect(
      prep.getByText('Parlez : les barres doivent bouger avec votre voix.'),
    ).toBeVisible();
    await prep.getByRole('button', { name: 'Entrer dans la salle' }).click();

    await page.getByRole('button', { name: "Commencer l'entretien" }).click();
    const skip = page.getByRole('button', { name: 'Passer' });
    const answer = page.getByRole('button', { name: 'Répondre', exact: true });
    // « Passer » n'existe que pendant la lecture de la question. La lecture peut
    // finir entre le moment où le bouton est vu et le clic : on réessaie jusqu'à
    // ce que « Répondre » soit là, au lieu d'attendre un bouton déjà retiré.
    await expect(async () => {
      if (await skip.isVisible()) await skip.click({ timeout: 1_000 });
      await expect(answer).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 30_000 });

    await answer.click();
    await expect(page.getByText('Thomas vous écoute')).toBeVisible();
    // L'orbe de Thomas (midi) écoute le micro.
    await expect(recruiterOrb(page, 'noon')).toHaveAttribute('data-state', 'listening');
    await expect(page.getByText('Micro ouvert', { exact: true })).toBeVisible();
    await expect(page.getByText(/min \d{2} restantes/)).toBeVisible();
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: "J'ai terminé" }).click();

    // Le serveur simulé refuse tout WAV qui n'est pas mono, 16 kHz, 16 bits (415).
    await expect(page.getByText('Question 2 sur 6')).toBeVisible();

    await page.getByRole('button', { name: "Arrêter l'entretien" }).click();
    await page
      .getByRole('dialog', { name: "Arrêter l'entretien ?" })
      .getByRole('button', { name: 'Arrêter et voir le bilan' })
      .click();
    await expect(page).toHaveURL(/\/results$/, { timeout: 15_000 });

    const firstQuestion = page.getByRole('group').filter({ hasText: 'Question 1' }).first();
    await firstQuestion.locator('summary').click();
    await expect(firstQuestion.getByText(/Réponse orale de \d+ secondes?/)).toBeVisible();
  });
});
