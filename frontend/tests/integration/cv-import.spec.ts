/**
 * Import d'un CV contre la vraie API : l'envoi du fichier, ce que le backend
 * enregistre une fois le profil relu, et ses refus à travers le proxy.
 */
import { api, expect, PASSWORD, registerAndOnboard, test, uniqueEmail } from './helpers';

const pdf = (size = 0) => ({
  name: 'cv.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.concat([Buffer.from('%PDF-1.7\n% un CV\n%%EOF\n'), Buffer.alloc(size, ' ')]),
});

test('a CV read at sign-up ends up in the profile once reviewed', async ({ page }) => {
  await page.goto('/register');
  await page.getByLabel('Prénom et nom').fill('Camille Durand');
  await page.getByLabel('Adresse e-mail').fill(uniqueEmail('cv'));
  await page.getByLabel('Mot de passe', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  const next = page.getByRole('button', { name: 'Continuer' });
  await next.click();
  await next.click();

  // Un CV lourd, mais permis.
  await page.locator('input[type="file"]').setInputFiles(pdf(4 * 1024 * 1024));
  await expect(page.getByText(/^3 expériences, 2 formations, 8 compétences/)).toBeVisible();
  expect(await api(page, 'get', '/api/profile')).toMatchObject({ experiences: [], skills: [] });

  await page.getByRole('button', { name: 'Retirer cette expérience' }).last().click();
  await next.click();
  await next.click();
  await page.getByRole('button', { name: 'Ouvrir mon tableau de bord' }).click();
  await expect(page).toHaveURL(/\/app$/);

  expect(await api(page, 'get', '/api/profile')).toMatchObject({
    target_role: 'Développeur backend',
    experience_level: 'junior',
    location: 'Lyon',
    experiences: [
      { company: 'Nordlys', start_date: '2025-09', end_date: null },
      { company: 'Acme', start_date: '2025-03', end_date: '2025-08' },
    ],
    education: [
      { start_year: 2024, year: 2026 },
      { start_year: 2021, year: 2024 },
    ],
  });
});

test('the API refuses a heavy file or another format, in the format of the contract', async ({
  page,
}) => {
  await registerAndOnboard(page);
  const send = async (file: ReturnType<typeof pdf>) => {
    const response = await page.request.post('/api/profile/import', { multipart: { file } });
    return { status: response.status(), body: (await response.json()) as unknown };
  };

  // Lu jusqu'au bout avant le refus : sinon, le proxy répondrait 502.
  expect(await send(pdf(5 * 1024 * 1024 + 300_000))).toMatchObject({
    status: 413,
    body: { error: { code: 'PAYLOAD_TOO_LARGE' } },
  });
  expect(await send({ ...pdf(), buffer: Buffer.from('PK, un document Word') })).toMatchObject({
    status: 422,
    body: {
      error: {
        code: 'VALIDATION_ERROR',
        details: { file: "Ce fichier n'est pas un PDF. Exportez votre CV en PDF, puis réessayez." },
      },
    },
  });
});
