/**
 * Utilitaires partagés des tests de bout en bout.
 */
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';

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
