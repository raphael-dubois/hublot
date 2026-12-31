/**
 * Les recherches proposées : tout est montré avant, rien ne change sans « Accepter », et
 * chaque issue se dit (refusée, dépassée, service en panne).
 */
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { api } from '../../api/client';
import type { IssuedKey, JobCriteria, JobSearchDetail, JobSearchesOverview } from '../../api/types';
import { keepProposal } from '../../mocks/features/searchProposals';
import { server } from '../../mocks/node';
import { loginAsDemo, renderWithProviders } from '../../test/utils';
import { SearchProposals } from './SearchProposals';

const criteria: JobCriteria = {
  query: 'Développeur',
  place: null,
  town_code: null,
  radius_km: null,
  contract_type: 'apprenticeship',
  posted_within_days: 30,
  sites: [],
};
const save = (search: object = criteria) => api.post<JobSearchDetail>('/job-searches', search);
const saved = async () => (await api.get<JobSearchesOverview>('/job-searches')).items;
const letIn = async (name: string) =>
  (await api.post<IssuedKey>('/agents', { name, can_propose_searches: true })).agent;
const sheet = () => screen.findByRole('region', { name: 'Recherches proposées' });

function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
}
const open = () =>
  renderWithProviders(
    <>
      <main id="contenu" tabIndex={-1}>
        <SearchProposals />
      </main>
      <Routes>
        <Route path="*" element={<Where />} />
      </Routes>
    </>,
  );

beforeEach(async () => {
  await loginAsDemo();
});

describe('SearchProposals', () => {
  it('does not exist without a proposal', async () => {
    await save();
    await letIn('Claude');
    const { container, queryClient } = open();
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(container.querySelector('section')).toBeNull();
  });

  it('shows what would change, and changes it only once accepted', async () => {
    const search = await save();
    const claude = await letIn('Claude');
    const after = { ...criteria, query: 'Développeur backend', posted_within_days: 7 };
    keepProposal(
      claude,
      { search_id: search.id, before: search.criteria, after },
      'Votre profil parle de serveurs.',
    );
    const { user } = open();
    const block = within(await sheet());
    expect(block.getByText(/^Claude vous en propose une\. Rien ne change/)).toBeInTheDocument();
    expect(block.getByText(/^«.Votre profil parle de serveurs\..»$/)).toBeInTheDocument();
    expect(block.getByText('Développeur').tagName).toBe('DEL');
    expect(block.getByText('Développeur backend')).toBeInTheDocument();
    // Le filtre qui reste se voit : il peut cacher les offres attendues.
    expect(block.getByText(/^Ne change pas\. .*Contrat.: Alternance\./)).toBeInTheDocument();
    expect((await saved())[0]!.criteria.query).toBe('Développeur');

    await user.click(block.getByRole('button', { name: /^Accepter/ }));
    expect(await screen.findByText('Recherche enregistrée.')).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent(`/app/offers?search=${search.id}`);
    await waitFor(() => expect(screen.queryByRole('region')).toBeNull());
    expect(await saved()).toMatchObject([{ id: search.id, criteria: after }]);
  });

  it('creates a new search once accepted', async () => {
    const claude = await letIn('Claude');
    keepProposal(claude, { search_id: null, before: null, after: criteria }, 'Pour commencer.');
    const { user } = open();
    const block = within(await sheet());
    expect(
      block.getByRole('heading', { name: /^Nouvelle recherche «.Développeur.»$/ }),
    ).toBeInTheDocument();
    expect(block.getByText('Toute la France')).toBeInTheDocument();
    expect(await saved()).toEqual([]);
    await user.click(block.getByRole('button', { name: /^Accepter/ }));
    await waitFor(async () => expect(await saved()).toMatchObject([{ criteria, alerts: true }]));
  });

  it('changes nothing when refused, and keeps the others', async () => {
    const search = await save();
    const [claude, ada] = [await letIn('Claude'), await letIn('Ada')];
    const before = search.criteria;
    const change = (query: string) => ({
      search_id: search.id,
      before,
      after: { ...before, query },
    });
    keepProposal(claude, change('Développeur backend'), 'Plus précis.');
    keepProposal(ada, change('Développeur Rust'), 'Plus rare.');
    const { user } = open();
    const block = within(await sheet());
    expect(block.getByText(/^(Claude et Ada|Ada et Claude) vous en proposent 2\./)).toBeVisible();
    expect(block.getByText(/^Ada, aujourd'hui à/)).toBeInTheDocument();

    await user.click(block.getAllByRole('button', { name: /^Refuser/ })[0]!);
    expect(await screen.findByText("Proposition refusée. Rien n'a changé.")).toBeInTheDocument();
    await waitFor(() => expect(block.getAllByRole('listitem')).toHaveLength(1));
    expect(screen.getByRole('heading', { name: 'Recherches proposées' })).toHaveFocus();
    await user.click(block.getByRole('button', { name: /^Refuser/ }));
    await waitFor(() => expect(screen.queryByRole('region')).toBeNull());
    expect((await saved())[0]!.criteria).toEqual(before);
  });

  it('says so when the search changed in the meantime', async () => {
    const search = await save();
    const claude = await letIn('Claude');
    const before = search.criteria;
    const after = { ...before, query: 'Développeur backend' };
    keepProposal(claude, { search_id: search.id, before, after }, 'Plus précis.');
    const { user } = open();
    const block = within(await sheet());
    await api.patch(`/job-searches/${search.id}`, { query: 'Comptable' });
    await user.click(block.getByRole('button', { name: /^Accepter/ }));
    expect(await screen.findByText(/^Cette recherche a changé depuis/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('region')).toBeNull());
    expect((await saved())[0]!.criteria.query).toBe('Comptable');
  });

  it('keeps the search when the service does not answer, and says it', async () => {
    const search = await save();
    const claude = await letIn('Claude');
    const before = search.criteria;
    const after = { ...before, query: 'Développeur backend' };
    keepProposal(claude, { search_id: search.id, before, after }, 'Plus précis.');
    server.use(
      http.post('/api/agents/proposals/:id/accept', () =>
        HttpResponse.json({
          search: { ...search, criteria: after, searched_at: null, offers: [] },
          searched: false,
        }),
      ),
    );
    const { user } = open();
    await user.click(within(await sheet()).getByRole('button', { name: /^Accepter/ }));
    expect(
      await screen.findByText(/^Recherche enregistrée, mais le service d'offres ne répond pas/),
    ).toBeInTheDocument();
  });
});
