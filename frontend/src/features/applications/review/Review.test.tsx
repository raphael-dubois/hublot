/**
 * Bilan de la recherche : une conclusion prudente, des taux qui se comparent, et
 * ce qu'il manque quand il y a trop peu de candidatures.
 */
import { screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Application } from '../../../api/types';
import { db, uuid } from '../../../mocks/db';
import { server } from '../../../mocks/node';
import { loginAsDemo, renderWithProviders } from '../../../test/utils';
import { Review } from './Review';

/** Remplace les candidatures de démonstration : `count` copies par ligne. */
function applications(...rows: [count: number, fields: Partial<Application>][]) {
  const s = db();
  const model = s.applications[0]!;
  s.realInterviews = [];
  s.applications = rows.flatMap(([count, fields]) =>
    Array.from({ length: count }, () => ({
      ...model,
      id: uuid(),
      status: 'applied' as const,
      contract_type: null,
      source: null,
      match_analysis: null,
      ...fields,
    })),
  );
}

const open = () => renderWithProviders(<Review addButton={<button>Ajouter</button>} />);
const block = (name: string | RegExp) => screen.findByRole('region', { name });
/** Chaque ligne telle qu'elle se lit : nom, taux, nombres. */
const rows = (region: HTMLElement) =>
  within(region)
    .getAllByRole('listitem')
    .map((row) =>
      [...row.children]
        .filter((cell) => !cell.hasAttribute('aria-hidden'))
        .map((cell) => cell.textContent)
        .join(' ')
        .replace(/\s/g, ' '),
    );

beforeEach(async () => {
  await loginAsDemo();
});

describe('the search review', () => {
  it('answers first, then compares the rates', async () => {
    applications(
      [3, { source: 'referral', status: 'interview', contract_type: 'cdi' }],
      [1, { source: 'referral', status: 'rejected', contract_type: 'cdi' }],
      [8, { source: 'linkedin', contract_type: 'cdi' }],
      [2, { source: 'indeed', contract_type: 'cdi' }],
      [4, { contract_type: 'cdi' }],
    );
    open();
    const answer = within(await block(/^Ce qui marche le mieux.: la recommandation\.$/));
    expect(answer.getByText(/^3 entretiens pour 4 candidatures/)).toHaveTextContent(
      "3 entretiens pour 4 candidatures : 75 %, contre 17 % pour l'ensemble.",
    );
    expect(answer.getByText('En attente').nextSibling).toHaveTextContent('14');

    const list = await block('Par source');
    const sources = within(list);
    expect(rows(list)).toEqual(['Recommandation 75 % 3 sur 4', 'LinkedIn 0 % 0 sur 8']);
    expect(sources.getByText(/^Trop peu pour un taux/)).toHaveTextContent('Indeed (2).');
    expect(sources.getByText(/^4 sans source renseignée/)).toBeInTheDocument();
    expect(sources.getByRole('link', { name: 'Compléter' })).toHaveAttribute(
      'href',
      '/app/applications?source=none&view=list',
    );
    expect(screen.getByText(/^Ensemble/)).toHaveTextContent('Ensemble : 17 %');
    // Un seul contrat, aucune annonce analysée : rien à comparer.
    expect(screen.queryByRole('region', { name: 'Par contrat' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Par compatibilité' })).not.toBeInTheDocument();
  });

  it('does not conclude when groups are close', async () => {
    applications(
      [2, { source: 'linkedin', status: 'interview' }],
      [4, { source: 'linkedin' }],
      [1, { source: 'indeed', status: 'offer' }],
      [4, { source: 'indeed' }],
    );
    open();
    const answer = within(await block('Rien ne se détache nettement.'));
    expect(answer.getByText('3 entretiens pour 11 candidatures envoyées.')).toBeInTheDocument();
    expect(rows(await block('Par source'))).toEqual([
      'LinkedIn 33 % 2 sur 6',
      'Indeed 20 % 1 sur 5',
    ]);
  });

  it('says what is missing before anything can be compared', async () => {
    applications([4, { source: 'linkedin' }]);
    open();
    const answer = within(await block("Pas encore d'entretien."));
    expect(answer.getByText('4 candidatures attendent encore une réponse.')).toBeInTheDocument();
    expect(screen.getByText(/^Pour comparer, il faut 3 envois/)).toBeInTheDocument();
    expect(screen.queryByText("Taux d'entretien")).not.toBeInTheDocument();
  });

  it.each([
    [0, 'Un premier bilan après 3 candidatures envoyées.'],
    [1, 'Encore 2 candidatures à envoyer pour un premier bilan.'],
    [2, 'Encore une candidature à envoyer pour un premier bilan.'],
  ])('with %i application sent, tells how many are missing', async (count, sentence) => {
    applications([count, {}], [5, { status: 'wishlist' }]);
    open();
    expect(await screen.findByText(sentence)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ajouter' })).toBeInTheDocument();
    expect(screen.queryByText('Envoyées')).not.toBeInTheDocument();
  });

  it('can be loaded again after a failure', async () => {
    server.use(
      http.get(
        '/api/stats/search',
        () =>
          HttpResponse.json(
            { error: { code: 'INTERNAL', message: 'Une erreur est survenue.', details: null } },
            { status: 500 },
          ),
        { once: true },
      ),
    );
    const { user } = open();
    expect(await screen.findByRole('alert')).toHaveTextContent('Une erreur est survenue.');
    await user.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText('Envoyées')).toBeInTheDocument();
  });
});
