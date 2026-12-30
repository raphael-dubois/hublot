/**
 * Agents, contre l'API simulée : le bouton de Claude ouvre sa fenêtre déjà remplie, la
 * page d'accord dit d'où vient la demande, et couper l'accès le retire. Tout tient sur
 * un téléphone. Les sites des agents ne sont jamais appelés.
 */
import { expect, type Page, test } from '@playwright/test';

const SETTINGS = '/app/settings?section=agents';
const ASKED = '/app/agents/accept?request=demo-claude';

test.beforeEach(async ({ context, page }) => {
  await context.route(/^https:\/\/(claude\.ai|chatgpt\.com)\//, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Chez l’agent</h1>' }),
  );
  await page.goto('/login');
  await page.getByLabel('Adresse e-mail').fill('alex@example.com');
  await page.getByLabel('Mot de passe', { exact: true }).fill('hublot-demo');
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(/\/app$/);
});

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test('Claude opens ready to add, then is let in and cut off', async ({ page }) => {
  await page.goto(SETTINGS);
  const section = page.getByRole('region', { name: 'Agents' });
  await expect(section.getByText("Aucun agent n'a accès à votre compte.")).toBeVisible();

  const popup = page.waitForEvent('popup');
  await section.getByRole('link', { name: 'Ajouter à Claude' }).click();
  const claude = await popup;
  await expect(claude).toHaveURL(/^https:\/\/claude\.ai\/customize\/connectors\?/);
  expect(new URL(claude.url()).searchParams.get('connectorUrl')).toBe(
    'https://hublot.example.com/mcp',
  );
  await expect(section.getByText('Confirmez dans Claude')).toBeVisible();

  // Claude renvoie ici, avec sa demande.
  await page.goto(ASKED);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Laisser entrer Claude.\?$/);
  await expect(page.getByText('Demande envoyée par claude.ai')).toBeVisible();
  await page.getByRole('switch', { name: 'Lire votre profil et vos candidatures' }).click();
  await page.getByRole('button', { name: 'Laisser entrer Claude' }).click();
  await expect(page).toHaveURL(/^https:\/\/claude\.ai\/api\/mcp\/auth_callback/);

  await page.goto(SETTINGS);
  await expect(section.getByText(/^Demande venue de claude\.ai, acceptée le /)).toBeVisible();
  await expect(
    section.getByRole('switch', { name: 'Lire votre profil et vos candidatures' }),
  ).not.toBeChecked();
  await section.getByRole('button', { name: /^Couper l'accès/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: "Couper l'accès" }).click();
  await expect(
    section.getByRole('heading', { name: "Claude n'a plus accès à votre compte." }),
  ).toBeVisible();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true });

  test('the guides, the key, the agent and its request fit', async ({ page }) => {
    await page.goto(SETTINGS);
    const section = page.getByRole('region', { name: 'Agents' });
    const popup = page.waitForEvent('popup');
    await section.getByRole('link', { name: 'Copier et ouvrir ChatGPT' }).tap();
    await expect(await popup).toHaveURL('https://chatgpt.com/plugins');
    await expect(section.getByText('Ajoutez un serveur MCP')).toBeVisible();
    expect(await overflow(page)).toBe(0);

    await section.getByRole('button', { name: 'Préparer pour Muse' }).tap();
    await expect(section.getByRole('heading', { name: 'Tout est prêt pour Muse' })).toBeVisible();
    await expect(section.getByRole('heading', { name: 'Muse', exact: true })).toBeVisible();
    expect(await overflow(page)).toBe(0);

    await page.goto(ASKED);
    await expect(page.getByRole('button', { name: 'Refuser' })).toBeVisible();
    expect(await overflow(page)).toBe(0);
  });
});
