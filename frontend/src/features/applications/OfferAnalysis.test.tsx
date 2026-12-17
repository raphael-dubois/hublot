/**
 * Tests de l'analyse d'offre : résultat affiché, et message clair avec
 * « Ajouter ma clé Gemini » quand aucune clé n'est encore enregistrée.
 */
import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Application } from '../../api/types';
import { db } from '../../mocks/db';
import { server } from '../../mocks/node';
import { loginAsDemo, renderWithProviders } from '../../test/utils';
import { OfferAnalysis } from './OfferAnalysis';

let application: Application;

beforeEach(async () => {
  await loginAsDemo();
  const { user_id: _owner, ...first } = db().applications[0]!;
  application = first;
});

describe('OfferAnalysis', () => {
  it('runs the analysis and shows the score and the four lists', async () => {
    const { user } = renderWithProviders(<OfferAnalysis application={application} />);

    await user.click(screen.getByRole('button', { name: "Analyser l'offre" }));

    // Le composant affiche le résultat dès que la candidature est mise à jour dans le cache.
    expect(await screen.findByRole('heading', { name: 'Vos forces' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Vos manques' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Questions probables' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Conseils' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Compatibilité : \d+ sur 100/ })).toBeInTheDocument();
  });

  it('asks for a Gemini key when none is saved yet', async () => {
    server.use(
      http.post('/api/applications/:id/analyze', () =>
        HttpResponse.json(
          {
            error: {
              code: 'AI_NOT_CONFIGURED',
              message: "Ajoutez votre clé Gemini dans les paramètres pour utiliser l'IA.",
              details: null,
            },
          },
          { status: 409 },
        ),
      ),
    );
    const { user } = renderWithProviders(<OfferAnalysis application={application} />);

    await user.click(screen.getByRole('button', { name: "Analyser l'offre" }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Ajoutez votre clé Gemini dans les paramètres pour utiliser l'IA.",
    );
    expect(screen.getByRole('link', { name: 'Ajouter ma clé Gemini' })).toHaveAttribute(
      'href',
      '/app/settings?section=ai',
    );
  });
});
