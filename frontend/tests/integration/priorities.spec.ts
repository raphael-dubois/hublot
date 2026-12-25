/**
 * Priorités du jour contre le vrai backend : un compte neuf complète son profil,
 * puis les actions suivent ce qu'il déclare, et disparaissent une fois faites.
 */
import { api, expect, registerAndOnboard, test } from './helpers';

/** Date en UTC, comme le backend, à `days` jours d'aujourd'hui. */
const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

test('the dashboard says what to do, then that nothing is urgent', async ({ page }) => {
  await registerAndOnboard(page);
  const priorities = page.getByRole('region', { name: 'Priorités du jour' });
  await priorities.getByRole('link', { name: 'Compléter mon profil' }).click();
  const skills = page.getByLabel('Compétences', { exact: true });
  await skills.fill('Rust');
  await skills.press('Enter');
  await page.getByRole('button', { name: 'Enregistrer le profil' }).click();
  await page.getByRole('link', { name: "Aujourd'hui" }).click();
  await expect(priorities.getByText("Rien d'urgent aujourd'hui.")).toBeVisible();

  const { id } = await api<{ id: string }>(page, 'post', '/api/applications', {
    company: 'Gammaflux',
    job_title: 'Chef de projet',
    status: 'applied',
    follow_up_at: day(-1),
  });
  await api(page, 'post', '/api/real-interviews', {
    company: 'Deltaworks',
    date: day(2),
    kind: 'hr',
  });
  await page.reload();
  await expect(priorities.getByRole('listitem')).toHaveText([
    /Préparez votre entretien chez Deltaworks\./,
    /Relancez Gammaflux\./,
  ]);

  // Déclaré depuis la fiche, un entretien vaut réponse : plus rien à relancer.
  await priorities.getByRole('listitem').filter({ hasText: 'Gammaflux' }).getByRole('link').click();
  await expect(page).toHaveURL(new RegExp(`/app/applications/${id}`));
  await page.getByRole('button', { name: 'Déclarer un entretien' }).click();
  const drawer = page.getByRole('dialog', { name: 'Déclarer un entretien' });
  await drawer.getByLabel(/Date/).fill(day(1));
  await drawer.getByRole('button', { name: "Déclarer l'entretien" }).click();
  await expect(drawer).toBeHidden();
  await page.getByRole('link', { name: "Aujourd'hui" }).click();
  await expect(priorities.getByRole('listitem')).toHaveText([
    /Préparez votre entretien chez Gammaflux\./,
    /Préparez votre entretien chez Deltaworks\./,
  ]);
});
