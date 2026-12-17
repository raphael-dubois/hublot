/**
 * Outils de la suite d'intégration (vrai backend, voir
 * `playwright.integration.config.ts`).
 *
 * La base PostgreSQL persiste d'un lancement à l'autre : chaque test ouvre
 * donc un compte neuf, avec une adresse e-mail unique.
 */
import { test as base, expect, type Page } from '@playwright/test';

export { expect };

/**
 * `test` de Playwright, plus une vérification automatique : le test échoue
 * si l'API a renvoyé une erreur 5xx, même quand l'interface l'a masquée.
 */
export const test = base.extend<{ apiFailures: string[] }>({
  apiFailures: [
    async ({ page }, provide) => {
      const failures: string[] = [];
      page.on('response', (response) => {
        const url = new URL(response.url());
        if (url.pathname.startsWith('/api/') && response.status() >= 500)
          failures.push(`${response.request().method()} ${url.pathname} -> ${response.status()}`);
      });
      await provide(failures);
      expect(failures, "l'API ne doit renvoyer aucune erreur 5xx").toEqual([]);
    },
    { auto: true },
  ],
});

export const PASSWORD = 'mot-de-passe-solide';

/** Adresse e-mail propre à ce lancement (la base réelle garde les comptes). */
export function uniqueEmail(prefix: string): string {
  return `${prefix}.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.com`;
}

/** Inscription par l'interface, puis onboarding avec les valeurs par défaut. */
export async function registerAndOnboard(
  page: Page,
  { name = 'Lou Bernard', email = uniqueEmail('lou'), password = PASSWORD } = {},
): Promise<{ email: string; password: string }> {
  await page.goto('/register');
  await page.getByLabel('Prénom et nom').fill(name);
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByLabel('Mot de passe', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  for (let step = 0; step < 4; step += 1)
    await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: 'Ouvrir mon tableau de bord' }).click();
  await expect(page).toHaveURL(/\/app$/);
  return { email, password };
}

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';

/**
 * Appel direct à l'API avec la session de la page : pour semer des données
 * ou vérifier ce que le backend a réellement enregistré.
 */
export async function api<T = unknown>(
  page: Page,
  method: Method,
  url: string,
  data?: unknown,
): Promise<T> {
  const response = await page.request[method](url, data === undefined ? {} : { data });
  expect(response.ok(), `${method.toUpperCase()} ${url} -> ${response.status()}`).toBe(true);
  return response.status() === 204 ? (undefined as T) : ((await response.json()) as T);
}

/** Passe la lecture de la question si elle est en cours, puis répond par écrit. */
export async function answerInWriting(page: Page, text: string): Promise<void> {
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
