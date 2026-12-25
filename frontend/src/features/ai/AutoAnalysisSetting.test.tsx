/**
 * Réglage de l'IA automatique : l'interrupteur dit son effet, et le choix est
 * enregistré sur le compte.
 */
import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { api } from '../../api/client';
import type { AiSettings } from '../../api/types';
import { server } from '../../mocks/node';
import { loginAsDemo, renderWithProviders } from '../../test/utils';
import { AutoAnalysisSetting } from './AutoAnalysisSetting';

beforeEach(async () => {
  await loginAsDemo();
});

describe('AutoAnalysisSetting', () => {
  it('turns the automatic AI off and says what it changes', async () => {
    const { user } = renderWithProviders(<AutoAnalysisSetting />);
    const toggle = await screen.findByRole('switch', { name: 'IA automatique' });
    expect(toggle).toBeChecked();

    await user.click(toggle);
    expect(await screen.findByText('Rien ne part chez Google sans votre clic.')).toBeVisible();
    await waitFor(() => expect(toggle).toBeEnabled());
    expect(toggle).not.toBeChecked();
    expect((await api.get<AiSettings>('/ai/settings')).auto_analysis).toBe(false);
  });

  it('explains what goes to Google behind the "?"', async () => {
    const { user } = renderWithProviders(<AutoAnalysisSetting />);
    await user.click(await screen.findByRole('button', { name: /^Aide : Ce qui part/ }));
    expect(screen.getByText(/Une note privée ne part jamais/)).toBeInTheDocument();
  });

  it('comes back to its position when the change is refused', async () => {
    server.use(http.patch('/api/ai/settings', () => HttpResponse.error()));
    const { user } = renderWithProviders(<AutoAnalysisSetting />);
    const toggle = await screen.findByRole('switch', { name: 'IA automatique' });
    await user.click(toggle);
    expect(await screen.findByText(/Impossible de joindre le serveur/)).toBeInTheDocument();
    expect(toggle).toBeChecked();
  });
});
