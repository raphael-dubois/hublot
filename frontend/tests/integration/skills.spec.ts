/**
 * Compétences contre le vrai backend : une annonce collée est lue sans un clic,
 * le plan et ses cases sont gardés par l'API, une compétence acquise rejoint le
 * profil, et le réglage de l'IA automatique est respecté.
 */
import { api, expect, registerAndOnboard, test } from './helpers';

interface Skill {
  key: string;
  status: string;
  in_profile: boolean;
  plan: { steps: { title: string; done: boolean }[] } | null;
}

interface Overview {
  items: Skill[];
  offers_todo: number;
}

const OFFER = 'Vous déployez nos services avec Kubernetes. Terraform est un plus.';

test('a new offer feeds the skills, and a plan leads to the profile', async ({ page }) => {
  await registerAndOnboard(page);
  await page.goto('/app/applications?new=1');
  const drawer = page.getByRole('dialog', { name: 'Nouvelle candidature' });
  await drawer.getByLabel(/Entreprise/).fill('Nordlys');
  await drawer.getByLabel(/Intitulé du poste/).fill('Développeuse plateforme');
  await drawer.getByLabel("Texte de l'offre").fill(OFFER);
  await drawer.getByRole('button', { name: 'Ajouter la candidature' }).click();
  await expect(page.getByRole('status').getByText('Candidature ajoutée.')).toBeVisible();

  // Sans aucun clic, l'annonce est lue et le suivi se remplit.
  await page
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: 'Compétences' })
    .click();
  await expect(
    page.getByRole('heading', { name: /À travailler d'abord.*Kubernetes/ }),
  ).toBeVisible();
  await expect(page.getByText("Votre annonce l'exige.")).toBeVisible();
  await expect(page.getByRole('link', { name: 'Nordlys' })).toBeVisible();
  await expect(page.getByText('1 annonce, un plus')).toBeVisible();

  await page.getByRole('button', { name: 'Commencer' }).click();
  const first = page.getByRole('checkbox', { name: 'Faire le point sur Kubernetes' });
  await first.click();
  await expect(first).toBeChecked();
  const kubernetes = async () =>
    (await api<Overview>(page, 'get', '/api/skills')).items.find((s) => s.key === 'kubernetes');
  await expect.poll(async () => (await kubernetes())?.plan?.steps[0]?.done).toBe(true);
  expect((await kubernetes())?.status).toBe('learning');

  // Le plan et ses cases survivent au rechargement.
  await page.reload();
  await expect(first).toBeChecked();
  await expect(page.getByText('1 étape sur 5')).toBeVisible();
  for (const step of (await page.getByRole('checkbox').all()).slice(1)) await step.click();
  await page.getByRole('button', { name: 'Marquer acquise' }).click();
  await expect(page.getByText('Kubernetes rejoint votre profil.')).toBeVisible();
  expect(await kubernetes()).toMatchObject({ status: 'acquired', in_profile: true });
  const profile = await api<{ skills: string[] }>(page, 'get', '/api/profile');
  expect(profile.skills).toContain('Kubernetes');
});

test('the automatic AI setting is kept, and nothing is read once it is off', async ({ page }) => {
  await registerAndOnboard(page);
  await page.goto('/app/settings?section=ai');
  await page.getByRole('switch', { name: 'IA automatique' }).click();
  await expect(page.getByText('Rien ne part chez Google sans votre clic.')).toBeVisible();
  expect(await api(page, 'get', '/api/ai/settings')).toMatchObject({ auto_analysis: false });

  await api(page, 'post', '/api/applications', {
    company: 'Nordlys',
    job_title: 'Développeuse plateforme',
    offer_text: OFFER,
  });
  await page.goto('/app/skills');
  await expect(
    page.getByText('Il reste une annonce à lire pour compléter ce classement.'),
  ).toBeVisible();
  // Assez longtemps pour qu'une lecture automatique soit partie.
  await page.waitForTimeout(1_500);
  expect((await api<Overview>(page, 'get', '/api/skills')).offers_todo).toBe(1);

  await page.getByRole('button', { name: 'Lire maintenant' }).click();
  await expect(
    page.getByRole('heading', { name: /À travailler d'abord.*Kubernetes/ }),
  ).toBeVisible();
  expect((await api<Overview>(page, 'get', '/api/skills')).offers_todo).toBe(0);
});
