import { mkdirSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

const OUT = 'captures';
mkdirSync(OUT, { recursive: true });

async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Adresse e-mail').fill('alex@example.com');
  await page.getByLabel('Mot de passe', { exact: true }).fill('hublot-demo');
  const read = page.waitForResponse((r) => r.url().endsWith('/analyze'));
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(/\/app$/);
  await read;
}
const PAGES: [string, string][] = [
  ['aujourdhui', '/app'],
  ['offres', '/app/offers'],
  ['candidatures', '/app/applications'],
  ['liste', '/app/applications?view=list'],
  ['nouvelle', '/app/applications?new=1'],
  ['entretiens', '/app/interviews'],
  ['competences', '/app/skills'],
  ['journal', '/app/journal'],
  ['memoire', '/app/memory'],
  ['parametres', '/app/settings'],
];
for (const scheme of ['light', 'dark'] as const)
  for (const [device, viewport] of [
    ['ordi', { width: 1440, height: 900 }],
    ['tel', { width: 390, height: 844 }],
  ] as const)
    test(`captures ${scheme} ${device}`, async ({ page }) => {
      test.setTimeout(180_000);
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.setViewportSize(viewport);
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: scheme });
      const shot = async (name: string, fullPage = false) => {
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(350);
        await page.screenshot({ path: `${OUT}/${scheme}-${device}-${name}.png`, animations: 'disabled', fullPage });
      };
      await page.goto('/');
      await shot('accueil', true);
      await page.goto('/login');
      await shot('connexion');
      await page.goto('/page-inconnue');
      await shot('404');
      await login(page);
      await page.goto('/app/offers');
      const search = page.getByRole('button', { name: 'Chercher', exact: true });
      await search.waitFor({ timeout: 8000 }).catch(() => {});
      if (await search.isVisible().catch(() => false)) await search.click();
      await page.waitForTimeout(2500);
      await shot('offres-resultats');
      await page.getByRole('link', { name: 'Candidatures' }).first().click();
      await page.waitForTimeout(700);
      await shot('menu-nombres');
      for (const [name, url] of PAGES) {
        await page.goto(url);
        await page.waitForTimeout(700);
        await shot(name);
      }
      if (device === 'tel') {
        await page.setViewportSize({ width: 360, height: 740 });
        await page.goto('/app/applications');
        await page.waitForTimeout(500);
        await shot('petit');
        await page.setViewportSize(viewport);
      }
      await page.goto('/app/applications?view=list');
      const ticks = page.getByRole('checkbox', { name: /^Comparer/ });
      await ticks.first().check({ force: true }).catch(() => {});
      await ticks.nth(1).check({ force: true }).catch(() => {});
      await page.waitForTimeout(400);
      await shot('liste-cochee');
      await page.goto('/app/settings?section=appearance');
      await page.waitForTimeout(500);
      await shot('parametres-apparence');
      await page.goto('/app');
      await page.getByRole('button', { name: "Ouvrir Hublot, l'assistant" }).click();
      await page.waitForTimeout(500);
      await shot('chatbot-accueil');
      await page.getByRole('textbox', { name: 'Écrire à Hublot' }).fill('Par quoi commencer ?');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(500);
      await shot('chatbot-reflechit');
      await page.waitForTimeout(3500);
      await shot('chatbot-reponse');
      if (device === 'tel') {
        await page.getByRole('button', { name: 'Fermer Hublot' }).click();
        await page.getByRole('button', { name: 'Plus', exact: true }).click();
        await page.waitForTimeout(400);
        await shot('plus');
      }
      expect(errors).toEqual([]);
    });
