/**
 * Les mots des agents : sur Aujourd'hui tant qu'ils ne sont pas lus, puis à côté de la
 * candidature dont ils parlent. L'agent simulé garde deux offres et parle d'une
 * candidature (`passBy`).
 */
import { screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { api } from '../../api/client';
import type { AgentWord, JobSearchDetail, Paginated } from '../../api/types';
import { db, uuid } from '../../mocks/db';
import { loginAsDemo, renderWithProviders } from '../../test/utils';
import { ApplicationDetailPage } from '../applications/ApplicationDetailPage';
import { WhileAway } from './WhileAway';

const search = () =>
  api.post<JobSearchDetail>('/job-searches', {
    query: 'Développeur backend',
    place: 'Lyon',
    contract_type: null,
    posted_within_days: 30,
    sites: [],
  });
const letIn = (request: string) =>
  api.post('/agents/requests/accept', { request, can_write: true });
const words = async () => (await api.get<Paginated<AgentWord>>('/agents/words')).items;
const unread = async () => (await words()).filter(({ seen_at }) => seen_at === null).length;
const sheet = () => screen.findByRole('region', { name: 'Pendant votre absence' });

beforeEach(async () => {
  await loginAsDemo();
});

describe('WhileAway', () => {
  it('does not exist without a word', async () => {
    await letIn('demo-claude');
    db().agentWords = [];
    const { container, queryClient } = renderWithProviders(<WhileAway />);
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(container.querySelector('section')).toBeNull();
  });

  it('says who came, what they left, and lets the person clear each word', async () => {
    await search();
    await letIn('demo-claude');
    const { user } = renderWithProviders(<WhileAway />);
    const block = within(await sheet());
    expect(block.getByText(/^Claude est passé aujourd'hui à \d+ h \d\d\.$/)).toBeInTheDocument();
    expect(await block.findByText('6 offres lues, 3 mots laissés.')).toBeInTheDocument();
    expect(block.getByText(/^«.L'annonce la plus récente/)).toBeInTheDocument();
    expect(block.getByText(/dans vos candidatures$/)).toBeInTheDocument();
    // Un seul agent : son nom est déjà dit.
    expect(block.queryByText(/^Claude, /)).not.toBeInTheDocument();

    const clear = () => block.getAllByRole('button', { name: /^C'est vu/ });
    await user.click(clear()[0]!);
    await waitFor(() => expect(clear()).toHaveLength(2));
    expect(screen.getByRole('heading', { name: 'Pendant votre absence' })).toHaveFocus();
    await user.click(clear()[0]!);
    await waitFor(() => expect(clear()).toHaveLength(1));
    await user.click(clear()[0]!);
    expect(await screen.findByText('Tout est vu.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Pendant votre absence' })).toBeNull();
    await waitFor(async () => expect(await unread()).toBe(0));
  });

  it('opens an offer in place, and keeps its line until the person is done', async () => {
    await search();
    await letIn('demo-claude');
    const { user } = renderWithProviders(<WhileAway />);
    const block = within(await sheet());
    await user.click(block.getAllByRole('button', { name: /^Lire l'offre/ })[0]!);
    const panel = within(await screen.findByRole('dialog'));
    expect(await panel.findByText('Vos missions')).toBeInTheDocument();
    expect(panel.getByText(/^«.L'annonce la plus récente/)).toBeInTheDocument();
    await waitFor(async () => expect(await unread()).toBe(2));
    expect(block.getAllByRole('button', { name: /^Lire l'offre/, hidden: true })).toHaveLength(2);

    await user.click(panel.getByRole('button', { name: 'Suivre cette offre' }));
    expect(await panel.findByRole('link', { name: 'Voir ma candidature' })).toBeInTheDocument();

    await user.click(panel.getByRole('button', { name: 'Écarter' }));
    expect(await block.findByText('Offre écartée.')).toBeInTheDocument();
    expect(await words()).toHaveLength(2);
    await user.click(block.getByRole('button', { name: /^Annuler/ }));
    await waitFor(() => expect(block.queryByText('Offre écartée.')).not.toBeInTheDocument());
    expect(await words()).toHaveLength(3);
  });

  it('signs each word when several agents came, one line per offer', async () => {
    await search();
    await letIn('demo-claude');
    await letIn('demo-local');
    renderWithProviders(<WhileAway />);
    const block = within(await sheet());
    expect(block.getByText('Claude et Claude Code sont passés.')).toBeInTheDocument();
    expect(block.getAllByRole('listitem')).toHaveLength(3);
    expect(block.getAllByText(/^Claude Code, aujourd'hui à/)).toHaveLength(3);
  });

  it('shows three subjects, then the others on demand', async () => {
    await search();
    await letIn('demo-claude');
    const [known] = db().agentWords!;
    const [, , third] = db().jobOffers!;
    db().agentWords!.push({ ...known!, id: uuid(), offer_id: third!.id });
    const { user } = renderWithProviders(<WhileAway />);
    const block = within(await sheet());
    expect(block.getAllByRole('listitem')).toHaveLength(3);
    await user.click(block.getByRole('button', { name: 'Afficher le dernier' }));
    expect(block.getAllByRole('listitem')).toHaveLength(4);
  });
});

describe('words on an application', () => {
  it('are beside it, and reading them clears them from Today', async () => {
    await letIn('demo-claude');
    const [left] = await words();
    renderWithProviders(
      <Routes>
        <Route path="/app/applications/:id" element={<ApplicationDetailPage />} />
      </Routes>,
      { route: `/app/applications/${left!.application_id}` },
    );
    const block = await screen.findByRole('region', { name: 'Les mots de vos agents' });
    expect(block).toHaveTextContent(/^«.Vous n'avez pas eu de réponse/);
    expect(block).toHaveTextContent(/Claude, aujourd'hui à \d+ h \d\d$/);
    await waitFor(async () => expect(await unread()).toBe(0));
  });
});
