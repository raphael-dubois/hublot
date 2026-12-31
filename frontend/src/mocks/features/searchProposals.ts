/**
 * Recherches proposées par les agents, dans le backend simulé (contrat, section 4.18).
 * L'agent simulé resserre la première recherche sur les annonces de la semaine. Comme dans
 * le vrai, rien ne change avant l'accord de la personne.
 */
import { http, type HttpHandler } from 'msw';
import type { Agent, JobCriteria, SearchProposal } from '../../api/types';
import { db, type Owned, uuid } from '../db';
import { nowIso } from '../time';
import { apiError, authed, errors, json, latency, noContent, param } from '../toolkit';
import {
  detail,
  jobSearchAccess,
  MAX_SEARCHES,
  reserved,
  run,
  same,
  searchesOf,
} from './jobSearch';

type StoredProposal = Omit<SearchProposal, 'agent_name'>;

const stored = () => (db().searchProposals ??= []);

/** Une proposition vaut tant que la recherche est restée la même. */
function holds(userId: string, { search_id, before, after }: StoredProposal): boolean {
  const searches = searchesOf(userId);
  return before
    ? searches.some(({ id, criteria }) => id === search_id && same(criteria, before))
    : !searches.some(({ criteria }) => same(criteria, after));
}

/** Celles qui attendent une réponse et celles qui ont été acceptées, la plus récente d'abord. */
function proposalsOf(userId: string): SearchProposal[] {
  const agents = (db().agents ?? []).filter((agent) => agent.user_id === userId);
  return stored()
    .flatMap((proposal) => {
      const agent = agents.find(({ id }) => id === proposal.agent_id);
      if (!agent) return [];
      const open = agent.can_propose_searches && !agent.revoked_at && holds(userId, proposal);
      return proposal.state === 'accepted' || open ? [{ ...proposal, agent_name: agent.name }] : [];
    })
    .toSorted((a, b) => b.proposed_at.localeCompare(a.proposed_at));
}

export const exportedProposals = (agent: Owned<Agent>) =>
  proposalsOf(agent.user_id).filter(({ agent_id }) => agent_id === agent.id);

export function forgetProposals(agents: ReadonlySet<string>) {
  db().searchProposals = stored().filter(({ agent_id }) => !agents.has(agent_id));
}

/** Garde une proposition de cet agent, à la place de la précédente sur la même recherche. */
export function keepProposal(
  agent: Pick<Agent, 'id'>,
  proposal: { search_id: string | null; before: JobCriteria | null; after: JobCriteria },
  reason: string,
) {
  db().searchProposals = stored().filter(
    (known) =>
      known.agent_id !== agent.id ||
      known.state !== 'waiting' ||
      known.search_id !== proposal.search_id,
  );
  stored().push({
    ...proposal,
    id: uuid(),
    agent_id: agent.id,
    reason,
    state: 'waiting',
    proposed_at: nowIso(),
    answered_at: null,
  });
}

/** Ce que propose l'agent simulé, s'il y a une recherche. */
export function propose(agent: Owned<Agent>) {
  const [search] = searchesOf(agent.user_id);
  if (!search || search.criteria.posted_within_days <= 7) return;
  keepProposal(
    agent,
    {
      search_id: search.id,
      before: search.criteria,
      after: { ...search.criteria, posted_within_days: 7 },
    },
    "Les annonces de plus d'une semaine ont souvent déjà beaucoup de candidats.",
  );
}

const missing = () => errors.notFound('Cette proposition');

export const proposalHandlers: HttpHandler[] = [
  http.get(
    '/api/agents/proposals',
    authed(({ user }) => {
      const items = proposalsOf(user.id);
      return json({ items, total: items.length });
    }),
  ),

  http.post(
    '/api/agents/proposals/:id/accept',
    authed(async ({ params, user }) => {
      await latency(900);
      if (jobSearchAccess(user.id) !== 'open') return reserved();
      const proposal = stored().find(({ id }) => id === param(params, 'id'));
      const agent = (db().agents ?? []).find(({ id }) => id === proposal?.agent_id);
      if (!proposal || agent?.user_id !== user.id || proposal.state !== 'waiting') return missing();
      if (!holds(user.id, proposal))
        return apiError(
          409,
          'CONFLICT',
          'Cette recherche a changé depuis la proposition. Demandez-en une autre à votre agent.',
        );
      const searches = searchesOf(user.id);
      let search = searches.find(({ id }) => id === proposal.search_id);
      if (search) search.criteria = proposal.after;
      else {
        if (searches.length >= MAX_SEARCHES)
          return errors.validation({
            name: "Vous avez déjà 10 recherches : supprimez-en une d'abord.",
          });
        search = {
          id: uuid(),
          user_id: user.id,
          name: null,
          criteria: proposal.after,
          alerts: true,
          searched_at: null,
          created_at: nowIso(),
          found: [],
        };
        (db().savedSearches ??= []).push(search);
      }
      Object.assign(proposal, {
        state: 'accepted',
        answered_at: nowIso(),
        search_id: search.id,
      });
      run(search, false);
      return json({ search: detail(search), searched: true });
    }),
  ),

  http.post(
    '/api/agents/proposals/:id/refuse',
    authed(({ params, user }) => {
      const id = param(params, 'id');
      const mine = proposalsOf(user.id).find((p) => p.id === id && p.state === 'waiting');
      if (!mine) return missing();
      db().searchProposals = stored().filter((proposal) => proposal.id !== id);
      return noContent();
    }),
  ),
];
