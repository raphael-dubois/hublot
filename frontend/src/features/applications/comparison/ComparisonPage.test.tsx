/**
 * La comparaison de deux annonces : le tableau sans IA, et l'avis de Hublot AI, demandé
 * tout seul mais jamais en boucle.
 */
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { api } from '../../../api/client';
import type { OfferComparison } from '../../../api/types';
import { db } from '../../../mocks/db';
import { server } from '../../../mocks/node';
import { loginAsDemo, renderWithProviders } from '../../../test/utils';
import { AutoReadingProvider } from '../../ai/AutoReading';
import { ComparisonPage } from './ComparisonPage';

/** Océane Logistique et Atelier Boréal, une annonce bien différente. */
let ocean: string;
let boreal: string;
/** Avis demandés à l'IA. */
let asked: number;

const idOf = (company: string) => db().applications.find((a) => a.company === company)!.id;
/** Fait lire les annonces : Hublot n'a plus qu'à les comparer. */
const readOffers = async (...ids: string[]) => {
  for (const id of ids) await api.post(`/applications/${id}/analyze`);
};
const open = (route = `?first=${ocean}&second=${boreal}`) =>
  renderWithProviders(
    <AutoReadingProvider>
      <ComparisonPage />
    </AutoReadingProvider>,
    { route: `/app/applications/compare${route}` },
  );
/**
 * Cellules des lignes qui portent ce titre : d'abord celle qui sépare les deux
 * annonces, puis celle qui les réunit.
 */
const cells = async (title: string) =>
  (await screen.findAllByRole('rowheader', { name: title })).map((header) =>
    within(header.closest('tr')!)
      .getAllByRole('cell')
      .map((cell) => cell.textContent),
  );
const opinion = () => screen.findByRole('heading', { name: 'À demander' });

beforeEach(async () => {
  localStorage.clear();
  await loginAsDemo();
  ocean = idOf('Océane Logistique');
  boreal = idOf('Atelier Boréal');
  await api.patch(`/applications/${boreal}`, {
    salary: '45-50 k€',
    remote_policy: 'remote',
    offer_text: 'Go et Docker au quotidien.',
  });
  asked = 0;
  server.use(
    http.post('/api/applications/compare', () => {
      asked += 1;
    }),
  );
});

describe('ComparisonPage', () => {
  it('shows what sets the offers apart, then what they share, without any AI', async () => {
    await readOffers(ocean, boreal);
    await api.patch('/skills/kubernetes', { status: 'acquired' });
    db().settings.mockMode = false;
    open();

    expect(await cells('Salaire')).toEqual([['38-42 k€', '45-50 k€']]);
    expect(await cells('Télétravail')).toEqual([['Hybride', 'Télétravail complet']]);
    // La même valeur des deux côtés n'est écrite qu'une fois, sous « En commun ».
    expect(await cells('Contrat')).toEqual([['CDI']]);
    expect(await cells('Lieu')).toEqual([['Lyon']]);
    // Acquise depuis l'analyse : le suivi d'aujourd'hui a le dernier mot.
    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'Kubernetes' })).toHaveAttribute(
        'data-status',
        'acquired',
      ),
    );
    expect(await cells('Vous les avez')).toEqual([
      ['RustPostgreSQLKubernetes', 'Aucune'],
      ['Docker'],
    ]);
    expect(await cells('À développer')).toEqual([['Anglais, un plus', 'Go']]);

    expect(await screen.findByRole('link', { name: 'Ajouter ma clé Gemini' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /l'avis/ })).not.toBeInTheDocument();
    expect(asked).toBe(0);
  });

  it('gets the opinion on its own, and points at the offer it favours', async () => {
    await readOffers(ocean, boreal);
    open();
    await opinion();
    expect(screen.getByText(/^Avis prêt\. Atelier Boréal se détache/)).toBeInTheDocument();
    const advised = screen.getByText('Conseil de Hublot AI').closest('th');
    expect(advised).toHaveAttribute('abbr', 'Atelier Boréal');
    expect(asked).toBe(1);
  });

  it('says so when nothing sets the offers apart', async () => {
    const twin = { salary: null, remote_policy: null, offer_text: null };
    await api.patch(`/applications/${ocean}`, twin);
    await api.patch(`/applications/${boreal}`, twin);
    open();
    expect(await screen.findByText(/^Rien ne sépare vraiment/)).toBeInTheDocument();
    expect(screen.queryByText('Conseil de Hublot AI')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Avantage à' })).not.toBeInTheDocument();
    expect(await cells('Salaire')).toEqual([['Non renseigné']]);
    // Rien à lire : Hublot dit ce qui manque au lieu de promettre une analyse.
    const missing = "Ajouter le texte de l'annonce";
    expect(await cells('Compatibilité')).toEqual([[missing, missing]]);
  });

  it('reads the offers first, so that the opinion is not outdated at once', async () => {
    await readOffers(ocean);
    let answer = () => {};
    server.use(
      http.post('/api/applications/:id/analyze', async () => {
        await new Promise<void>((resolve) => (answer = resolve));
      }),
    );
    open();
    expect(await screen.findByText(/^Hublot AI les comparera dès/)).toBeInTheDocument();
    expect(await screen.findByText('Hublot AI lit cette annonce…')).toBeInTheDocument();
    expect(await cells('Compétences')).toEqual([
      ['Visibles une fois les deux annonces analysées.'],
    ]);
    expect(asked).toBe(0);
    answer();
    await opinion();
    expect(asked).toBe(1);
    expect(screen.queryByText(/a changé depuis/)).not.toBeInTheDocument();
  });

  it('does not insist after a failure, and tries again on demand', async () => {
    await readOffers(ocean, boreal);
    const error = { code: 'AI_PROVIDER_ERROR', message: 'Gemini ne répond pas.', details: null };
    let failing = true;
    server.use(
      http.post('/api/applications/compare', () => {
        if (!failing) return undefined;
        asked += 1;
        return HttpResponse.json({ error }, { status: 503 });
      }),
    );
    const { user } = open();
    expect(await screen.findByRole('alert')).toHaveTextContent('Gemini ne répond pas.');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(asked).toBe(1);

    failing = false;
    await user.click(screen.getByRole('button', { name: "Demander l'avis de Hublot AI" }));
    expect(screen.getByRole('heading', { name: "L'avis de Hublot AI" })).toHaveFocus();
    await opinion();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(asked).toBe(2);
  });

  it('never asks in a loop for an opinion that stays outdated', async () => {
    await readOffers(ocean, boreal);
    const answer: OfferComparison = {
      first_id: ocean,
      second_id: boreal,
      preferred_id: boreal,
      summary: 'Atelier Boréal paie mieux.',
      points: [{ topic: 'Rémunération', preferred_id: boreal, comment: '45-50 k€.' }],
      questions: [],
      outdated: true,
      compared_at: '2026-12-24T09:00:00Z',
    };
    server.use(
      http.post('/api/applications/compare', () => {
        asked += 1;
        return HttpResponse.json(answer);
      }),
    );
    open();
    expect(await screen.findByText('Une annonce a changé depuis cet avis.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Refaire l'avis" })).toBeInTheDocument();
    expect(screen.getByText('Atelier Boréal paie mieux.')).toBeInTheDocument();
    // Le tableau montre les données du jour : un avis périmé n'y désigne personne.
    expect(screen.queryByText('Conseil de Hublot AI')).not.toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(asked).toBe(1);
  });

  it('waits for a click when Hublot does nothing on its own', async () => {
    await readOffers(ocean, boreal);
    await api.patch('/ai/settings', { auto_analysis: false });
    const { user } = open();
    const button = await screen.findByRole('button', { name: "Demander l'avis de Hublot AI" });
    expect(asked).toBe(0);
    await user.click(button);
    await opinion();
    expect(asked).toBe(1);
  });

  it('changes one of the offers on the spot', async () => {
    const { user } = open();
    const second = await screen.findByRole('combobox', { name: 'Seconde annonce' });
    await waitFor(() => expect(second).toHaveValue(boreal));
    // On ne compare pas une annonce à elle-même.
    expect(within(second).getByRole('option', { name: /^Océane Logistique/ })).toBeDisabled();
    await user.selectOptions(second, idOf('Phare Énergie'));
    expect(await screen.findByRole('link', { name: 'Ingénieur logiciel junior' })).toHaveAttribute(
      'href',
      `/app/applications/${idOf('Phare Énergie')}`,
    );
    expect(await cells('Télétravail')).toEqual([['Hybride', 'Sur site']]);
  });

  it('asks for the missing offer, and says when one no longer exists', async () => {
    const { user, unmount } = open(`?first=${ocean}`);
    expect(await screen.findByText(/^Choisissez l'autre annonce/)).toBeInTheDocument();
    const second = screen.getByRole('combobox', { name: 'Seconde annonce' });
    await waitFor(() => expect(within(second).getAllByRole('option').length).toBeGreaterThan(2));
    await user.selectOptions(second, boreal);
    expect(await cells('Salaire')).toEqual([['38-42 k€', '45-50 k€']]);
    unmount();

    open(`?first=${ocean}&second=${crypto.randomUUID()}`);
    expect(await screen.findByRole('alert')).toHaveTextContent('Cette candidature est introuvable');
  });

  it('invites to add an application when there is nothing to compare with', async () => {
    db().applications.splice(1);
    open('');
    expect(await screen.findByText('Il faut deux candidatures pour comparer.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ajouter une candidature' })).toHaveAttribute(
      'href',
      '/app/applications?new=1',
    );
  });
});
