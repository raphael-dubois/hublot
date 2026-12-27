/**
 * La coque : le bandeau « Mode démo IA », qui dépend des réglages IA de la
 * personne et pas seulement du serveur, et ce que Hublot fait tout seul.
 */
import { screen, waitFor, within } from '@testing-library/react';
import { delay, http } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { api } from '../api/client';
import { queryKeys } from '../api/keys';
import { db } from '../mocks/db';
import { server } from '../mocks/node';
import { loginAsDemo, renderWithProviders } from '../test/utils';
import { AppShell } from './AppShell';

const BANNER = /Mode démo IA/;
const VALID_KEY = `AIza${'x'.repeat(35)}`;

beforeEach(async () => {
  await loginAsDemo();
});

describe('AppShell demo banner', () => {
  it('shows the banner when the server has no key and the user relies on the Hublot AI', async () => {
    db().settings.mockMode = true;
    renderWithProviders(<AppShell />, { route: '/app' });

    expect(await screen.findByText(BANNER)).toBeInTheDocument();
  });

  it('hides the banner when the user has saved their own Gemini key', async () => {
    db().settings.mockMode = true;
    await api.put('/ai/settings', { provider: 'own_key', api_key: VALID_KEY });
    const { queryClient } = renderWithProviders(<AppShell />, { route: '/app' });

    // Les réglages IA sont chargés : le bandeau aurait eu le temps d'apparaître.
    await waitFor(() =>
      expect(queryClient.getQueryState(queryKeys.aiSettings)?.status).toBe('success'),
    );
    expect(screen.getAllByRole('link', { name: /tableau de bord/ }).length).toBeGreaterThan(0);
    expect(screen.queryByText(BANNER)).not.toBeInTheDocument();
  });
});

describe('AppShell automatic reading', () => {
  it('says what Hublot is doing, and where to turn it off', async () => {
    server.use(http.post('/api/applications/:id/analyze', () => delay('infinite')));
    const { user } = renderWithProviders(<AppShell />, { route: '/app' });

    // Dans le rail et dans la barre du téléphone ; le CSS n'en montre qu'un.
    const [help] = await screen.findAllByRole('button', { name: /^Aide : Ce que Hublot fait/ });
    const status = help!.closest('aside')!;
    expect(within(status).getByText('Océane Logistique')).toBeInTheDocument();
    await user.click(help!);
    // jsdom ne sait pas ouvrir un `popover` : pour lui, la bulle reste cachée.
    const setting = within(status).getByRole('link', {
      name: "Régler l'IA automatique",
      hidden: true,
    });
    expect(setting).toHaveAttribute('href', '/app/settings?section=ai');
  });
});

describe('AppShell job search', () => {
  const lastSearch = () => db().jobSearches![db().users[0]!.id]!;
  const searchHoursAgo = async (hours: number) => {
    await api.put('/job-search', { query: 'Comptable', place: 'Lyon' });
    const at = new Date(Date.now() - hours * 3_600_000).toISOString();
    lastSearch().searched_at = at;
    return at;
  };

  it('looks for new offers when the person comes back', async () => {
    const before = await searchHoursAgo(13);
    renderWithProviders(<AppShell />, { route: '/app' });
    await waitFor(() => expect(lastSearch().searched_at).not.toBe(before));
    expect(lastSearch().offers.filter((offer) => offer.is_new)).toHaveLength(1);
  });

  it('leaves a recent search alone', async () => {
    const before = await searchHoursAgo(11);
    const { queryClient } = renderWithProviders(<AppShell />, { route: '/app' });
    await waitFor(() =>
      expect(queryClient.getQueryState(queryKeys.jobSearch)?.status).toBe('success'),
    );
    expect(queryClient.isMutating()).toBe(0);
    expect(lastSearch().searched_at).toBe(before);
  });
});

describe('AppShell navigation', () => {
  const rail = () => screen.findByRole('navigation', { name: 'Navigation principale' });

  it('tells the search under way from what follows the person', async () => {
    renderWithProviders(<AppShell />, { route: '/app/offers' });
    const nav = within(await rail());
    const pages = (chapter: string) =>
      within(nav.getByRole('list', { name: chapter }))
        .getAllByRole('link')
        .map((link) => link.textContent?.replace(/^(\D+?)(\d.*)?$/, '$1'));

    expect(pages('Votre recherche')).toEqual(['Offres', 'Candidatures', 'Entretiens']);
    expect(pages('Votre parcours')).toEqual([
      'Compétences',
      'Journal de bord',
      'Mémoire de carrière',
    ]);
    expect(nav.getByRole('link', { name: /^Offres/ })).toHaveAttribute('aria-current', 'page');
  });

  it('counts what calls for a gesture, and says what it counts', async () => {
    const [first] = db().applications;
    first!.status = 'applied';
    first!.follow_up_at = '2020-01-06';
    const due = (await api.get<{ total: number }>('/applications', { query: { follow_up: 'due' } }))
      .total;
    await api.put('/job-search', { query: 'Comptable', place: 'Lyon' });
    db().jobSearches![db().users[0]!.id]!.offers[0]!.is_new = true;
    renderWithProviders(<AppShell />, { route: '/app' });

    const nav = within(await rail());
    expect(
      await nav.findByRole('link', { name: /^Offres.*, 1 nouvelle offre$/ }),
    ).toBeInTheDocument();
    expect(due).toBeGreaterThan(0);
    expect(
      await nav.findByRole('link', {
        name: new RegExp(`^Candidatures.*, ${due} relances? à faire$`),
      }),
    ).toBeInTheDocument();
    expect(nav.getByRole('link', { name: 'Entretiens' })).toBeInTheDocument();
  });

  it('puts the rest behind « Plus » on a phone', async () => {
    const { user } = renderWithProviders(<AppShell />, { route: '/app/journal' });
    const tabs = within(await screen.findByRole('navigation', { name: 'Pages du quotidien' }));
    expect(tabs.getAllByRole('link')).toHaveLength(4);
    const more = tabs.getByRole('button', { name: 'Plus' });
    // Le journal n'a pas d'onglet : « Plus » dit qu'on y est.
    expect(more).toHaveAttribute('data-current', 'true');

    await user.click(more);
    const rest = within(screen.getByRole('navigation', { name: 'Autres pages', hidden: true }));
    expect(rest.getByRole('link', { name: 'Paramètres', hidden: true })).toBeInTheDocument();
    expect(rest.getByRole('button', { name: 'Se déconnecter', hidden: true })).toBeInTheDocument();
    await user.click(rest.getByRole('link', { name: 'Compétences', hidden: true }));
    expect(more).toHaveAttribute('aria-expanded', 'false');
  });
});
