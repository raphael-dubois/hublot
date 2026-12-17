/**
 * Entretiens contre le vrai backend : simulation écrite jusqu'au bilan, tour
 * visé déduit des entretiens réels, réponse orale envoyée en WAV (micro
 * factice de Chromium), reprise et suppression, entretien réel modifié.
 */
import type { Page } from '@playwright/test';
import { answerInWriting, api, expect, registerAndOnboard, test } from './helpers';

/** Compte « Alex Martin » avec une candidature et deux entretiens réels passés. */
async function alexWithTwoRounds(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerAndOnboard(page, { name: 'Alex Martin' });
  const application = await api<{ id: string }>(page, 'post', '/api/applications', {
    company: 'Océane Logistique',
    job_title: 'Développeur backend Rust',
    status: 'interview',
  });
  for (const [round, date, kind] of [
    [1, '2026-11-20', 'hr'],
    [2, '2026-11-27', 'technical'],
  ] as const) {
    await api(page, 'post', '/api/real-interviews', {
      application_id: application.id,
      date,
      kind,
      round_number: round,
    });
  }
  await page.reload();
}

test('a written mock interview goes from preparation to results', async ({ page }) => {
  await alexWithTwoRounds(page);
  await page
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: 'Entretiens' })
    .click();
  await page.getByRole('button', { name: 'Préparer une simulation' }).first().click();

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
  await page.getByRole('button', { name: "Commencer l'entretien" }).click();
  await expect(page.getByText('Question 1 sur 3')).toBeVisible();
  await expect(page.getByText(/Bonjour Alex/)).toBeVisible();

  await answerInWriting(
    page,
    "Lors de mon stage chez Acme, j'ai réduit le temps de réponse d'une API de 2 secondes à 200 ms grâce à des index PostgreSQL.",
  );
  await expect(page.getByText('Question 2 sur 3')).toBeVisible();
  await answerInWriting(
    page,
    "Votre stack Rust correspond à ce que j'ai pratiqué ; j'ai envie de contribuer à vos API dès le premier mois.",
  );
  await expect(page.getByText('Question 3 sur 3')).toBeVisible();

  // En mode démo, l'évaluation répond en quelques millisecondes : on retarde
  // /finish (qui part tout de même vers le vrai backend) pour voir l'écran
  // d'attente, comme avec Gemini.
  await page.route('**/api/mock-interviews/*/finish', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await answerInWriting(
    page,
    "Un désaccord sur l'architecture bloquait l'équipe : j'ai organisé un atelier, comparé deux options chiffrées, et nous avons livré à temps.",
  );
  await expect(page.getByText('Claire délibère…')).toBeVisible();
  // L'orbe de Claire réfléchit, puis pose sa coche quand le bilan est prêt.
  const orb = page.locator('svg[data-state][data-variant="morning"]');
  await expect(orb).toHaveAttribute('data-state', 'thinking');
  await expect(orb).toHaveAttribute('data-state', 'done', { timeout: 15_000 });
  await expect(page).toHaveURL(/\/results$/, { timeout: 15_000 });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bilan : entretien RH');
  await expect(page.getByRole('img', { name: /Score global : \d+ sur 100/ })).toBeVisible();

  await page.getByRole('button', { name: 'Enregistrer ce bilan dans mon journal' }).click();
  await expect(
    page.getByRole('button', { name: 'Bilan enregistré dans le journal' }),
  ).toBeDisabled();
});

test.describe('voice answers', () => {
  test.use({ permissions: ['microphone'] });

  // Le test ne tourne que si le navigateur peut capturer le micro factice.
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

  test('a spoken answer is accepted by the API as WAV, then the interview is stopped', async ({
    page,
  }) => {
    await alexWithTwoRounds(page);
    await page.goto('/app/interviews?kind=technical');
    const prep = page.getByRole('dialog', { name: 'Préparer une simulation' });
    await expect(prep.getByRole('radio', { name: /Entretien technique/ })).toBeChecked();
    await prep.getByRole('button', { name: 'Entrer dans la salle' }).click();

    await page.getByRole('button', { name: "Commencer l'entretien" }).click();
    const skip = page.getByRole('button', { name: 'Passer' });
    const answer = page.getByRole('button', { name: 'Répondre', exact: true });
    // La lecture peut finir entre le moment où « Passer » est vu et le clic.
    await expect(async () => {
      if (await skip.isVisible()) await skip.click({ timeout: 1_000 });
      await expect(answer).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 30_000 });

    await answer.click();
    await expect(page.getByText('Thomas vous écoute')).toBeVisible();
    await expect(page.locator('svg[data-state][data-variant="noon"]')).toHaveAttribute(
      'data-state',
      'listening',
    );
    await page.waitForTimeout(1500);
    // Le backend refuse tout fichier qui n'est pas un WAV mono 16 kHz 16 bits (415).
    const upload = page.waitForResponse((r) => r.url().endsWith('/answer'));
    await page.getByRole('button', { name: "J'ai terminé" }).click();
    expect((await upload).status()).toBe(200);
    await expect(page.getByText('Question 2 sur 6')).toBeVisible();

    await page.getByRole('button', { name: "Arrêter l'entretien" }).click();
    await page
      .getByRole('dialog', { name: "Arrêter l'entretien ?" })
      .getByRole('button', { name: 'Arrêter et voir le bilan' })
      .click();
    await expect(page).toHaveURL(/\/results$/, { timeout: 15_000 });
    const firstQuestion = page.getByRole('group').filter({ hasText: 'Question 1' }).first();
    await firstQuestion.locator('summary').click();
    await expect(firstQuestion.getByText('[Transcription simulée en mode démo]')).toBeVisible();
  });
});

test('an in-progress mock interview is resumed, then deleted', async ({ page }) => {
  await registerAndOnboard(page);
  await api(page, 'post', '/api/mock-interviews', {
    kind: 'hr',
    difficulty: 'standard',
    question_count: 3,
    application_id: null,
    language: 'fr',
  });

  await page.goto('/app/interviews');
  await page.getByRole('link', { name: 'Reprendre' }).click();
  await expect(page).toHaveURL(/\/app\/interviews\/[0-9a-f-]+$/);
  await expect(page.getByRole('heading', { name: 'Entretien RH avec Claire' })).toBeVisible();

  await page.goto('/app/interviews');
  await page.getByRole('button', { name: /Supprimer la simulation du/ }).click();
  await page
    .getByRole('dialog', { name: 'Supprimer cette simulation ?' })
    .getByRole('button', { name: 'Supprimer la simulation' })
    .click();
  await expect(page.getByRole('button', { name: /Supprimer la simulation du/ })).toHaveCount(0);
  expect((await api<{ total: number }>(page, 'get', '/api/mock-interviews')).total).toBe(0);
});

test('a real interview is edited, then deleted', async ({ page }) => {
  await registerAndOnboard(page);
  const interview = await api<{ id: string }>(page, 'post', '/api/real-interviews', {
    company: 'Deltaworks',
    date: '2026-12-01',
    kind: 'hr',
  });

  await page.goto('/app/interviews');
  await page.getByRole('button', { name: /Modifier l'entretien du/ }).click();
  const drawer = page.getByRole('dialog');
  await drawer.getByRole('combobox', { name: 'Issue' }).selectOption('offer');
  await drawer.getByRole('radio', { name: '5 : Très bien' }).check();
  await drawer.getByLabel("Ce qui s'est bien passé").fill('Bon échange sur le salaire.');
  await drawer.getByRole('button', { name: /Enregistrer/ }).click();
  await expect(drawer).toHaveCount(0);
  expect(await api(page, 'get', `/api/real-interviews/${interview.id}`)).toMatchObject({
    outcome: 'offer',
    feeling: 5,
    went_well: 'Bon échange sur le salaire.',
    company: 'Deltaworks',
  });

  await page.getByRole('button', { name: /Modifier l'entretien du/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Supprimer cet entretien ?' })
    .getByRole('button', { name: "Supprimer l'entretien" })
    .click();
  await expect(page.getByRole('button', { name: /Modifier l'entretien du/ })).toHaveCount(0);
  expect((await api<{ total: number }>(page, 'get', '/api/real-interviews')).total).toBe(0);
});
