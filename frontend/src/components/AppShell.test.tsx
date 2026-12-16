/**
 * Tests du bandeau « Mode démo IA » de la coque : il dépend des réglages IA
 * de l'utilisateur, pas seulement de l'absence de clé Gemini sur le serveur.
 */
import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { api } from '../api/client';
import { queryKeys } from '../api/keys';
import { db } from '../mocks/db';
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
