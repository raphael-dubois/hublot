/**
 * Agents, contre l'API simulée : le bouton de Claude ouvre sa fenêtre déjà remplie, la
 * page d'accord dit d'où vient la demande, et couper l'accès le retire. Ses mots attendent
 * sur Aujourd'hui, puis à côté de l'offre. La recherche qu'il propose attend un accord.
 * Tout tient sur un téléphone. Les sites des
 * agents ne sont jamais appelés.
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

/** Une recherche, puis Claude, qui passe aussitôt : trois mots et une proposition. */
async function letClaudeIn(page: Page) {
  await page.evaluate(async () => {
    const post = (path: string, body: object) =>
      fetch(`/api${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    await post('/job-searches', {
      query: 'Développeur backend',
      place: 'Lyon',
      contract_type: null,
      posted_within_days: 30,
      sites: [],
    });
    await post('/agents/requests/accept', {
      request: 'demo-claude',
      can_write: true,
      can_propose_searches: true,
    });
  });
  await page.goto('/app');
}

test('its words wait on Today, then beside the offer', async ({ page }) => {
  await letClaudeIn(page);
  const sheet = page.getByRole('region', { name: 'Pendant votre absence' });
  await expect(sheet.getByText(/^Claude est passé aujourd'hui à/)).toBeVisible();
  await expect(sheet.getByRole('listitem')).toHaveCount(3);

  // Lue sur place, puis de retour à sa ligne.
  const read = sheet.getByRole('button', { name: /^Lire l'offre/ }).first();
  await read.click();
  const panel = page.getByRole('dialog');
  await expect(panel.getByRole('region', { name: 'Les mots de vos agents' })).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Vos missions' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(read).toBeFocused();
  await sheet
    .getByRole('button', { name: /^C'est vu/ })
    .first()
    .click();
  await expect(sheet.getByRole('listitem')).toHaveCount(2);
  await expect(sheet.getByRole('heading', { name: 'Pendant votre absence' })).toBeFocused();

  await page.goto('/app/offers');
  const kept = page.getByRole('region', { name: 'Gardées par Claude' });
  await expect(kept.getByRole('listitem')).toHaveCount(2);
  await expect(page.getByRole('heading', { name: 'Les autres offres' })).toBeVisible();
  // Sur grand écran, la première de la liste est ouverte : c'est une offre gardée.
  await expect(kept.getByRole('button', { name: /^Développeur/ }).first()).toHaveAttribute(
    'aria-current',
    'true',
  );
});

test('a proposed search waits for an answer, then shows its offers', async ({ page }) => {
  await letClaudeIn(page);
  const sheet = page.getByRole('region', { name: 'Recherches proposées' });
  await expect(sheet.getByRole('heading', { name: /^Changer «/ })).toBeVisible();
  await expect(sheet.getByText('7 jours')).toBeVisible();
  await sheet.getByRole('button', { name: /^Accepter/ }).click();
  await expect(page).toHaveURL(/\/app\/offers\?search=/);
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('link', { name: /depuis 7 jours$/ })).toBeVisible();
  // Ce que Claude avait gardé est toujours là.
  await expect(
    page.getByRole('region', { name: 'Gardées par Claude' }).getByRole('listitem'),
  ).toHaveCount(2);
});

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

  test('the guides, the key, the agent, its request and its words fit', async ({ page }) => {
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

    await letClaudeIn(page);
    await expect(page.getByRole('region', { name: 'Pendant votre absence' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Recherches proposées' })).toBeVisible();
    expect(await overflow(page)).toBe(0);
    await page.goto('/app/offers');
    await expect(page.getByRole('region', { name: 'Gardées par Claude' })).toBeVisible();
    expect(await overflow(page)).toBe(0);
  });
});
