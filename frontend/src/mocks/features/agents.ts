/**
 * Agents dans le backend simulé (contrat, section 4.18). Aucun agent ne vient vraiment :
 * `demo-claude` et `demo-local` sont des demandes toujours valables, pour voir la page
 * d'accord (`/app/agents/accept?request=demo-claude`). Toute autre a expiré.
 */
import { http, type HttpHandler } from 'msw';
import type { Agent, AgentInput, AgentRequest } from '../../api/types';
import { db, type Owned, uuid } from '../db';
import { nowIso } from '../time';
import { authed, errors, json, noContent, param, readJson, strip } from '../toolkit';

const SERVER_URL = 'https://hublot.example.com/mcp';
const MAX_AGENTS = 10;
const NAME_MAX = 40;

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

const agentsOf = (userId: string) =>
  (db().agents ??= []).filter((agent) => agent.user_id === userId);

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
      const items = agentsOf(user.id).map(strip);
      return json({ items, total: items.length, server_url: SERVER_URL });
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
      return json({ agent: strip(agent), key: `hublot_${uuid().replaceAll('-', '')}` }, 201);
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
      return json(strip(agent));
    }),
  ),

  http.post(
    '/api/agents/:id/revoke',
    authed(({ params, user }) => {
      const agent = agentsOf(user.id).find(({ id }) => id === param(params, 'id'));
      if (!agent) return errors.notFound('Cet agent');
      agent.revoked_at ??= nowIso();
      return json(strip(agent));
    }),
  ),

  http.delete(
    '/api/agents/:id',
    authed(({ params, user }) => {
      const agent = agentsOf(user.id).find(({ id }) => id === param(params, 'id'));
      if (!agent) return errors.notFound('Cet agent');
      db().agents = (db().agents ?? []).filter((other) => other !== agent);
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
      return json({ ...asked, known: known ? strip(known) : null });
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
      const known = agentsOf(user.id).find(({ host }) => host === asked.host);
      if (known)
        Object.assign(known, {
          name,
          can_write: input.can_write ?? false,
          can_read_profile: input.can_read_profile ?? false,
          created_at: nowIso(),
          revoked_at: null,
        });
      else if (isFull(user.id)) return full();
      else add(user.id, input, name, asked.host);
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
