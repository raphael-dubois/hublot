/**
 * Utilitaires partagés des tests de bout en bout.
 */
import { fileURLToPath } from 'node:url';
import { expect, type Page } from '@playwright/test';

/** Chemin absolu d'un fichier du dossier `assets/` à la racine du dépôt. */
export function assetPath(name: string): string {
  return fileURLToPath(new URL(`../../../assets/${name}`, import.meta.url));
}

/**
 * Capture d'écran destinée au README : animations coupées (mouvement réduit)
 * et polices chargées, pour un rendu identique d'un lancement à l'autre.
 */
export async function captureForReadme(page: Page, name: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: assetPath(name), animations: 'disabled' });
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
