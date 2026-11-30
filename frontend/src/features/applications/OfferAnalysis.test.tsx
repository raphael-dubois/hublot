/**
 * Tests de l'analyse d'offre : résultat affiché, et message clair avec
 * « Ajouter ma clé Gemini » quand le quota quotidien est atteint.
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

  it('explains the exhausted quota and offers to add a Gemini key', async () => {
    server.use(
      http.post('/api/applications/:id/analyze', () =>
        HttpResponse.json(
          {
            error: {
              code: 'AI_QUOTA_EXCEEDED',
              message: 'Vous avez utilisé tout votre quota IA du jour.',
              details: null,
            },
          },
          { status: 429 },
        ),
      ),
    );
    const { user } = renderWithProviders(<OfferAnalysis application={application} />);

    await user.click(screen.getByRole('button', { name: "Analyser l'offre" }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Vous avez utilisé tout votre quota IA du jour.',
    );
    expect(screen.getByRole('link', { name: 'Ajouter ma clé Gemini' })).toHaveAttribute(
      'href',
      '/app/settings?section=ai',
    );
  });
});
