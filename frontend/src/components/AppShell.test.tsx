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
