/**
 * Agents dans le backend simulé (contrat, section 4.18). Aucun agent ne vient vraiment :
 * `demo-claude` et `demo-local` sont des demandes toujours valables, pour voir la page
 * d'accord (`/app/agents/accept?request=demo-claude`). Toute autre a expiré. Un agent
 * accepté avec le droit de laisser des mots passe aussitôt (`passBy`) ; avec celui de
 * proposer des recherches, il en propose une (`propose`).
 */
import { http, type HttpHandler } from 'msw';
import type { Agent, AgentInput, AgentRequest, AgentWord } from '../../api/types';
import { db, type Owned, uuid } from '../db';
import { nowIso } from '../time';
import { exportedProposals, forgetProposals, propose } from './searchProposals';
import { authed, errors, json, noContent, param, readJson, strip } from '../toolkit';

const SERVER_URL = 'https://hublot.example.com/mcp';
const MAX_AGENTS = 10;
const NAME_MAX = 40;

/** Ce que dit l'agent simulé des offres qu'il garde. */
const REASONS = [
  "L'annonce la plus récente de cette recherche. À demander : combien de jours sur place.",
  "Les missions sont bien décrites, mais l'annonce ne dit rien de l'équipe.",
];

type Asked = Omit<AgentRequest, 'known'>;

const REQUESTS: Record<string, Asked & { back: string }> = {
  'demo-claude': {
    name: 'Claude',
    host: 'claude.ai',
    can_write: true,
    can_read_profile: true,
    back: 'https://claude.ai/api/mcp/auth_callback',
  },
  'demo-local': {
    name: 'Claude Code',
    host: 'localhost',
    can_write: true,
    can_read_profile: true,
    back: 'http://localhost:3118/callback',
  },
};

export const agentsOf = (userId: string) =>
  (db().agents ??= []).filter((agent) => agent.user_id === userId);

const wordsOf = (agentId: string) =>
  (db().agentWords ??= []).filter((word) => word.agent_id === agentId);

/** L'agent tel que l'API le donne. */
const shown = (agent: Owned<Agent>) => ({ ...strip(agent), words: wordsOf(agent.id).length });

/** Mots de la personne, le plus récent d'abord, sans ceux des offres écartées. */
function wordsFor(userId: string): AgentWord[] {
  const { jobOffers = [], applications } = db();
  return agentsOf(userId)
    .flatMap((agent) =>
      wordsOf(agent.id).flatMap((word) => {
        const offer = jobOffers.find(({ id, hidden }) => id === word.offer_id && !hidden);
        const application = applications.find(({ id }) => id === word.application_id);
        const job_title = offer?.title ?? application?.job_title;
        const company = offer?.company ?? application?.company;
        return job_title && company
          ? [{ ...word, agent_name: agent.name, job_title, company }]
          : [];
      }),
    )
    .toSorted((a, b) => b.created_at.localeCompare(a.created_at));
}

/** Les agents dans l'export du compte, avec leurs mots. */
export const exportedAgents = (userId: string) =>
  agentsOf(userId).map((agent) => ({
    ...shown(agent),
    messages: wordsFor(userId).filter((word) => word.agent_id === agent.id),
    proposals: exportedProposals(agent),
  }));

/** Retire ces agents, et leurs mots avec eux. */
function forget(gone: (agent: Owned<Agent>) => boolean) {
  const s = db();
  const ids = new Set((s.agents ?? []).filter(gone).map(({ id }) => id));
  s.agents = s.agents?.filter(({ id }) => !ids.has(id));
  s.agentWords = s.agentWords?.filter((word) => !ids.has(word.agent_id));
  forgetProposals(ids);
}

export const forgetAgents = (userId: string) => forget((agent) => agent.user_id === userId);

/** Une visite : l'agent garde deux offres et parle d'une candidature, s'il y en a. */
export function passBy(agent: Owned<Agent>) {
  const { jobOffers = [], applications } = db();
  const offers = jobOffers.filter((o) => o.user_id === agent.user_id && !o.hidden);
  const application = applications.find(
    (a) => a.user_id === agent.user_id && a.status === 'applied',
  );
  const now = nowIso();
  const said = [
    ...offers.slice(0, REASONS.length).map((offer, i) => ({
      offer_id: offer.id,
      application_id: null,
      text: REASONS[i]!,
    })),
    ...(application
      ? [
          {
            offer_id: null,
            application_id: application.id,
            text: "Vous n'avez pas eu de réponse depuis l'envoi. L'annonce est toujours en ligne.",
          },
        ]
      : []),
  ].filter((word) =>
    wordsOf(agent.id).every(
      (known) => known.offer_id !== word.offer_id || known.application_id !== word.application_id,
    ),
  );
  for (const word of said)
    db().agentWords?.push({
      ...word,
      id: uuid(),
      agent_id: agent.id,
      created_at: now,
      seen_at: null,
    });
  agent.visits.unshift({
    started_at: now,
    ended_at: now,
    offers: offers.length,
    words: said.length,
  });
}

const expired = () =>
  errors.validation({ request: "Cette demande n'est plus valable. Recommencez depuis l'agent." });

function nameProblem(name: unknown): string | null {
  if (typeof name !== 'string' || !name.trim()) return 'Donnez un nom à cet agent.';
  return name.trim().length > NAME_MAX ? `${NAME_MAX} caractères au maximum.` : null;
}

function add(userId: string, input: AgentInput, name: string, host: string | null) {
  const agent: Owned<Agent> = {
    id: uuid(),
    user_id: userId,
    name,
    host,
    can_write: input.can_write ?? false,
    can_read_profile: input.can_read_profile ?? false,
    can_propose_searches: input.can_propose_searches ?? false,
    created_at: nowIso(),
    revoked_at: null,
    visits: [],
    words: 0,
  };
  (db().agents ??= []).push(agent);
  return agent;
}

const isFull = (userId: string) =>
  agentsOf(userId).filter((agent) => !agent.revoked_at).length >= MAX_AGENTS;

const full = () =>
  errors.validation({ name: `Vous avez déjà ${MAX_AGENTS} agents : coupez-en un d'abord.` });

export const agentHandlers: HttpHandler[] = [
  http.get(
    '/api/agents',
    authed(({ user }) => {
      const items = agentsOf(user.id).map(shown);
      return json({ items, total: items.length, server_url: SERVER_URL });
    }),
  ),

  http.get(
    '/api/agents/words',
    authed(({ user }) => {
      const items = wordsFor(user.id);
      return json({ items, total: items.length });
    }),
  ),

  http.post(
    '/api/agents/words/:id/seen',
    authed(({ params, user }) => {
      const mine = agentsOf(user.id).flatMap((agent) => wordsOf(agent.id));
      const word = mine.find(({ id }) => id === param(params, 'id'));
      if (!word) return errors.notFound('Ce mot');
      word.seen_at ??= nowIso();
      return noContent();
    }),
  ),

  http.post(
    '/api/agents',
    authed(async ({ request, user }) => {
      const input = (await readJson(request)) as AgentInput | null;
      const problem = nameProblem(input?.name);
      if (!input?.name || problem) return errors.validation({ name: problem ?? '' });
      if (isFull(user.id)) return full();
      const agent = add(user.id, input, input.name.trim(), null);
      return json({ agent: shown(agent), key: `hublot_${uuid().replaceAll('-', '')}` }, 201);
    }),
  ),

  http.patch(
    '/api/agents/:id',
    authed(async ({ request, params, user }) => {
      const agent = agentsOf(user.id).find(({ id }) => id === param(params, 'id'));
      if (!agent) return errors.notFound('Cet agent');
      const input = ((await readJson(request)) ?? {}) as AgentInput;
      const problem = input.name === undefined ? null : nameProblem(input.name);
      if (problem) return errors.validation({ name: problem });
      agent.name = input.name?.trim() ?? agent.name;
      agent.can_write = input.can_write ?? agent.can_write;
      agent.can_read_profile = input.can_read_profile ?? agent.can_read_profile;
      agent.can_propose_searches = input.can_propose_searches ?? agent.can_propose_searches;
      return json(shown(agent));
    }),
  ),

  http.post(
    '/api/agents/:id/revoke',
    authed(({ params, user }) => {
      const agent = agentsOf(user.id).find(({ id }) => id === param(params, 'id'));
      if (!agent) return errors.notFound('Cet agent');
      agent.revoked_at ??= nowIso();
      return json(shown(agent));
    }),
  ),

  http.delete(
    '/api/agents/:id',
    authed(({ params, user }) => {
      const agent = agentsOf(user.id).find(({ id }) => id === param(params, 'id'));
      if (!agent) return errors.notFound('Cet agent');
      forget((other) => other === agent);
      return noContent();
    }),
  ),

  http.post(
    '/api/agents/requests/read',
    authed(async ({ request, user }) => {
      const found = REQUESTS[String((await readJson(request))?.request)];
      if (!found) return expired();
      const { back: _back, ...asked } = found;
      const known = agentsOf(user.id).find(({ host }) => host === asked.host);
      return json({ ...asked, known: known ? shown(known) : null });
    }),
  ),

  http.post(
    '/api/agents/requests/accept',
    authed(async ({ request, user }) => {
      const body = await readJson(request);
      const asked = REQUESTS[String(body?.request)];
      if (!asked) return expired();
      const input = (body ?? {}) as AgentInput;
      const name = input.name?.trim() || asked.name;
      let known = agentsOf(user.id).find(({ host }) => host === asked.host);
      if (known)
        Object.assign(known, {
          name,
          can_write: input.can_write ?? false,
          can_read_profile: input.can_read_profile ?? false,
          can_propose_searches: input.can_propose_searches ?? false,
          created_at: nowIso(),
          revoked_at: null,
        });
      else if (isFull(user.id)) return full();
      else known = add(user.id, input, name, asked.host);
      if (known.can_write) passBy(known);
      if (known.can_propose_searches) propose(known);
      return json({ redirect_to: `${asked.back}?code=demo` });
    }),
  ),

  http.post(
    '/api/agents/requests/refuse',
    authed(async ({ request }) => {
      const asked = REQUESTS[String((await readJson(request))?.request)];
      return asked ? json({ redirect_to: `${asked.back}?error=access_denied` }) : expired();
    }),
  ),
];
