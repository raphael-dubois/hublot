/**
 * Agents contre le vrai backend : un agent demande l'accès comme le font ChatGPT et
 * Claude (OAuth 2.1), la personne répond sur la page d'accord, et il lit ce qu'elle a
 * permis, rien de plus. Même chose avec une clé, et ses mots arrivent sur Aujourd'hui.
 * Une recherche qu'il propose ne change rien avant l'accord de la personne. Coupé, il
 * n'entre plus.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { api, expect, registerAndOnboard, test } from './helpers';

const BACK = 'https://agent.example.com/retour';
const SETTINGS = '/app/settings?section=agents';

const base64url = (bytes: Buffer) => bytes.toString('base64url');

/** Une demande de l'agent au serveur MCP. */
const ask = (page: Page, secret: string, method: string, params: object = {}) =>
  page.request.post('/mcp', {
    headers: {
      Authorization: `Bearer ${secret}`,
      Accept: 'application/json, text/event-stream',
    },
    data: { jsonrpc: '2.0', id: 1, method, params },
  });

/** L'agent se sert d'un outil. */
async function use<T>(page: Page, secret: string, name: string, args: object = {}): Promise<T> {
  const response = await ask(page, secret, 'tools/call', { name, arguments: args });
  const { result } = (await response.json()) as {
    result: { isError: boolean; structuredContent: T };
  };
  expect(result.isError, name).toBe(false);
  return result.structuredContent;
}

/** Ce que l'agent lit des recherches de la personne. */
interface Searches {
  searches: { query: string; place: string | null }[];
}

/** Les outils que Hublot propose à cet agent, ou le code de son refus. */
async function toolsOf(page: Page, secret: string): Promise<string[] | number> {
  const response = await ask(page, secret, 'tools/list');
  if (!response.ok()) return response.status();
  const { result } = (await response.json()) as { result: { tools: { name: string }[] } };
  return result.tools.map(({ name }) => name);
}

test('an agent asks, the person answers, and it reads only what was allowed', async ({ page }) => {
  await registerAndOnboard(page);
  await page.route('https://agent.example.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Chez l’agent</h1>' }),
  );
  const { client_id } = await api<{ client_id: string }>(page, 'post', '/oauth/register', {
    client_name: 'Mon agent',
    redirect_uris: [BACK],
    token_endpoint_auth_method: 'none',
  });
  const origin = new URL(page.url()).origin;
  const verifier = base64url(randomBytes(32));
  const query = new URLSearchParams({
    response_type: 'code',
    client_id,
    redirect_uri: BACK,
    state: 'etat',
    scope: 'offers words profile offline_access',
    code_challenge: base64url(createHash('sha256').update(verifier).digest()),
    code_challenge_method: 'S256',
    resource: `${origin}/mcp`,
  });

  // Première demande refusée : l'agent l'apprend, et rien n'est gardé.
  await page.goto(`/oauth/authorize?${query}`);
  await expect(page).toHaveURL(/\/app\/agents\/accept\?request=/);
  await expect(page.getByText('Demande envoyée par agent.example.com')).toBeVisible();
  await page.getByRole('button', { name: 'Refuser' }).click();
  await expect(page).toHaveURL(/^https:\/\/agent\.example\.com\/retour\?.*error=access_denied/);

  // La seconde est acceptée, sans le profil.
  await page.goto(`/oauth/authorize?${query}`);
  await page.getByLabel('Son nom dans Hublot').fill('Veilleur');
  const profile = page.getByRole('switch', { name: 'Lire votre profil et vos candidatures' });
  await expect(profile).toBeChecked();
  await profile.click();
  await page.getByRole('button', { name: 'Laisser entrer Mon agent' }).click();
  await expect(page).toHaveURL(/^https:\/\/agent\.example\.com\/retour\?.*code=/);
  const back = new URL(page.url());
  expect(back.searchParams.get('state')).toBe('etat');

  const exchanged = await page.request.post(`${origin}/oauth/token`, {
    form: {
      grant_type: 'authorization_code',
      client_id,
      code: back.searchParams.get('code') ?? '',
      redirect_uri: BACK,
      code_verifier: verifier,
      resource: `${origin}/mcp`,
    },
  });
  expect(exchanged.status()).toBe(200);
  const { access_token } = (await exchanged.json()) as { access_token: string };
  expect(await toolsOf(page, access_token)).toEqual([
    'list_searches',
    'list_job_offers',
    'read_job_offer',
    'keep_offer',
    'leave_word',
    'list_my_words',
    'preview_search',
  ]);

  // Le profil s'ouvre depuis les réglages, et vaut dès la demande suivante.
  await page.goto(SETTINGS);
  const section = page.getByRole('region', { name: 'Agents' });
  await expect(section.getByRole('heading', { name: 'Veilleur' })).toBeVisible();
  await expect(section.getByText(/^Demande venue de agent\.example\.com/)).toBeVisible();
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.ok());
  await section.getByRole('switch', { name: 'Lire votre profil et vos candidatures' }).click();
  await saved;
  expect(await toolsOf(page, access_token)).toContain('read_profile');

  await section.getByRole('button', { name: /^Couper l'accès/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: "Couper l'accès" }).click();
  await expect(
    section.getByRole('heading', { name: "Veilleur n'a plus accès à votre compte." }),
  ).toBeVisible();
  expect(await toolsOf(page, access_token)).toBe(401);
});

test('an access key opens the door to a program of one’s own', async ({ page }) => {
  await registerAndOnboard(page);
  await page.goto(SETTINGS);
  const section = page.getByRole('region', { name: 'Agents' });
  // Hublot tourne ici en local : les agents qui passent par Internet ne sont pas proposés.
  await expect(section.getByRole('link', { name: 'Ajouter à Claude' })).toHaveCount(0);
  await section.getByRole('button', { name: "Voir l'adresse" }).click();
  await section.getByRole('button', { name: "Créer une clé d'accès" }).click();
  await section.getByLabel("Le nom de l'agent").fill('Mon script');
  await section.getByRole('button', { name: 'Créer la clé' }).click();
  await expect(section.getByRole('heading', { name: 'Voici la clé de Mon script' })).toBeVisible();
  const key = await section.getByText(/^hublot_/).innerText();
  expect(await toolsOf(page, key)).toContain('list_job_offers');

  // Une fois quittée, la page ne la montre plus.
  await page.reload();
  await expect(section.getByRole('heading', { name: 'Mon script' })).toBeVisible();
  await expect(section.getByText(/^hublot_/)).toHaveCount(0);
});

test('a kept offer waits on Today, and the agent learns that it was read', async ({ page }) => {
  await registerAndOnboard(page);
  await api(page, 'post', '/api/job-searches', {
    query: 'Développeur backend',
    place: 'Lyon',
    contract_type: null,
    posted_within_days: 30,
    sites: [],
  });
  const { key } = await api<{ key: string }>(page, 'post', '/api/agents', {
    name: 'Veilleur',
    can_write: true,
  });
  const { offers } = await use<{ offers: { id: string; title: string }[] }>(
    page,
    key,
    'list_job_offers',
  );
  const [offer] = offers;
  await use(page, key, 'keep_offer', { offer_id: offer.id, reason: 'Le salaire est écrit.' });

  await page.goto('/app');
  const sheet = page.getByRole('region', { name: 'Pendant votre absence' });
  await expect(sheet.getByText(/^Veilleur est passé aujourd'hui à/)).toBeVisible();
  await expect(sheet.getByText(/^«.Le salaire est écrit\..»$/)).toBeVisible();
  const seen = page.waitForResponse((r) => r.url().endsWith('/seen') && r.status() === 204);
  await sheet.getByRole('button', { name: /^Lire l'offre/ }).click();
  await seen;
  const words = await use<{ words: { state: string }[] }>(page, key, 'list_my_words');
  expect(words.words.map(({ state }) => state)).toEqual(['read']);

  // Lu ne veut pas dire perdu : l'offre reste en tête de sa recherche.
  await page.goto('/app/offers');
  const kept = page.getByRole('region', { name: 'Gardées par Veilleur' });
  await expect(kept.getByRole('button', { name: offer.title })).toBeVisible();

  // Écartée, elle emporte son mot, et l'agent en tient compte.
  await page.getByRole('button', { name: 'Écarter' }).click();
  await expect(kept.getByText('Offre écartée.')).toBeVisible();
  const after = await use<{ words: { state: string }[] }>(page, key, 'list_my_words');
  expect(after.words.map(({ state }) => state)).toEqual(['dismissed']);
});

test('a proposed search changes nothing until the person accepts it', async ({ page }) => {
  await registerAndOnboard(page);
  const { id } = await api<{ id: string }>(page, 'post', '/api/job-searches', {
    query: 'Développeur',
    place: null,
    contract_type: null,
    posted_within_days: 30,
    sites: [],
  });
  const { key } = await api<{ key: string }>(page, 'post', '/api/agents', {
    name: 'Veilleur',
    can_write: true,
  });
  // Sans le droit, l'outil n'est même pas proposé.
  expect(await toolsOf(page, key)).not.toContain('update_search');
  await page.goto(SETTINGS);
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.ok());
  await page.getByRole('switch', { name: 'Vous proposer des recherches' }).click();
  await saved;
  expect(await toolsOf(page, key)).toContain('update_search');

  await use(page, key, 'update_search', {
    search_id: id,
    query: 'Développeur backend',
    place: 'Grenoble',
    radius_km: 30,
    reason: 'Votre profil parle de serveurs.',
  });
  const before = await use<Searches>(page, key, 'list_searches');
  expect(before.searches).toMatchObject([{ query: 'Développeur', place: null }]);

  await page.goto('/app');
  const sheet = page.getByRole('region', { name: 'Recherches proposées' });
  await expect(sheet.getByText(/Votre profil parle de serveurs/)).toBeVisible();
  await expect(sheet.getByText('Grenoble, 30')).toBeVisible();
  await sheet.getByRole('button', { name: /^Accepter/ }).click();
  await expect(page).toHaveURL(/\/app\/offers\?search=/);
  await expect(sheet).toHaveCount(0);
  await expect(page.getByText(/répond(ent)? à votre recherche/)).toBeVisible();
  const after = await use<Searches>(page, key, 'list_searches');
  expect(after.searches).toMatchObject([{ query: 'Développeur backend', place: 'Grenoble' }]);
});
