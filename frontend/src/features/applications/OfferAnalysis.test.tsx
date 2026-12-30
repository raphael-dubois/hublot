/**
 * Analyse d'offre : lancée par la personne ou par Hublot, avec un message clair
 * sans clé Gemini, et les compétences demandées telles qu'elles sont aujourd'hui.
 */
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { useApplication } from '../../api/applications';
import { api } from '../../api/client';
import { db } from '../../mocks/db';
import { server } from '../../mocks/node';
import { loginAsDemo, renderWithProviders } from '../../test/utils';
import { AutoReadingProvider } from '../ai/AutoReading';
import { OfferAnalysis } from './OfferAnalysis';

/** La candidature d'Océane Logistique, dont l'annonce reste à lire. */
let id: string;

/** Comme la fiche d'une candidature : l'analyse suit le cache. */
function Page() {
  const { data } = useApplication(id);
  return data ? <OfferAnalysis application={data} /> : null;
}

const openAutomatic = () =>
  renderWithProviders(
    <AutoReadingProvider>
      <input aria-label="Ailleurs" />
      <Page />
    </AutoReadingProvider>,
    { route: `/app/applications/${id}` },
  );

const score = () => screen.findByRole('img', { name: /Compatibilité : \d+ sur 100/ });

beforeEach(async () => {
  localStorage.clear();
  await loginAsDemo();
  id = db().applications[0]!.id;
});

describe('OfferAnalysis', () => {
  it('runs the analysis and shows the score and the four lists', async () => {
    const { user } = renderWithProviders(<Page />);
    await user.click(await screen.findByRole('button', { name: "Analyser l'offre" }));
    // Le bouton a disparu : le focus reste dans la section.
    expect(screen.getByRole('heading', { name: "Analyse de l'offre" })).toHaveFocus();

    expect(await score()).toBeInTheDocument();
    for (const name of ['Vos forces', 'Vos manques', 'Questions probables', 'Conseils'])
      expect(screen.getByRole('heading', { name })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Relancer l'analyse" })).toBeInTheDocument();
  });

  it('is read by Hublot without a click, and leaves the focus alone', async () => {
    let answer = () => {};
    server.use(
      http.post('/api/applications/:id/analyze', async () => {
        await new Promise<void>((resolve) => (answer = resolve));
      }),
    );
    const { user } = openAutomatic();
    expect(await screen.findByText('Hublot AI lit cette annonce…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Analyser l'offre" })).not.toBeInTheDocument();

    await user.type(screen.getByRole('textbox', { name: 'Ailleurs' }), 'Je tape');
    answer();
    expect(await score()).toBeInTheDocument();
    expect(screen.getByText(/^Analyse terminée : compatibilité \d+ sur 100/)).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Ailleurs' })).toHaveFocus();
  });

  it('explains a failure, then tries again', async () => {
    const error = { code: 'AI_PROVIDER_ERROR', message: 'Gemini ne répond pas.', details: null };
    server.use(
      http.post(
        '/api/applications/:id/analyze',
        () => HttpResponse.json({ error }, { status: 503 }),
        { once: true },
      ),
    );
    const { user } = renderWithProviders(<Page />);
    await user.click(await screen.findByRole('button', { name: "Analyser l'offre" }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Gemini ne répond pas.');
    await user.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await score()).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('asks for a Gemini key when none is saved yet', async () => {
    db().settings.mockMode = false;
    const { user } = renderWithProviders(<Page />);
    await user.click(await screen.findByRole('button', { name: "Analyser l'offre" }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Ajoutez votre clé Gemini dans les paramètres');
    expect(within(alert).getByRole('link', { name: 'Ajouter ma clé Gemini' })).toHaveAttribute(
      'href',
      '/app/settings?section=ai',
    );
  });

  it('says that a changed offer needs a new analysis', async () => {
    await api.post(`/applications/${id}/analyze`);
    await api.patch(`/applications/${id}`, { offer_text: 'Rust et Go.' });
    renderWithProviders(<Page />);
    expect(await screen.findByText(/celle-ci n'est plus à jour/)).toBeInTheDocument();
  });

  it('compares the skills asked for with what the person has today', async () => {
    await api.post(`/applications/${id}/analyze`);
    // Acquise depuis l'analyse, commencée, et jamais travaillée.
    await api.patch('/skills/kubernetes', { status: 'acquired' });
    await api.patch('/skills/docker', { status: 'learning' });
    renderWithProviders(<Page />);

    const owned = await screen.findByRole('list', { name: 'Vous les avez' });
    await waitFor(() => expect(owned).toHaveTextContent('Kubernetes'));
    expect(within(owned).getByRole('link', { name: 'Kubernetes' })).toHaveAttribute(
      'href',
      '/app/skills?skill=kubernetes',
    );
    const missing = screen.getByRole('list', { name: 'À développer' });
    expect(within(missing).getByText('Docker')).toHaveTextContent('Docker, en cours');
    expect(within(missing).getByText('Anglais')).toHaveTextContent('Anglais, un plus');
  });

  it('trusts the analysis once the application is closed', async () => {
    await api.post(`/applications/${id}/analyze`);
    await api.patch(`/applications/${id}`, { status: 'rejected' });
    renderWithProviders(<Page />);
    const missing = await screen.findByRole('list', { name: 'À développer' });
    expect(missing).toHaveTextContent('Kubernetes');
    // Sans annonce en cours qui la demande, elle n'a plus de fiche.
    await waitFor(() =>
      expect(within(missing).queryByRole('link', { name: 'Kubernetes' })).not.toBeInTheDocument(),
    );
  });
});
