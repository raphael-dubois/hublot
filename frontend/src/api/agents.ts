/**
 * Agents que la personne laisse entrer (contrat, section 4.18) : ceux qui sont reliés,
 * et la demande d'un agent qui frappe à la porte.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import { queryKeys } from './keys';
import type { Agent, AgentInput, AgentList, AgentRequest, IssuedKey } from './types';

export function useAgents() {
  return useQuery({
    queryKey: queryKeys.agents,
    queryFn: ({ signal }) => api.get<AgentList>('/agents', { signal }),
    // On relie un agent depuis un autre onglet : au retour, il doit être là.
    refetchOnWindowFocus: 'always',
  });
}

/** Un agent qui entre avec une clé. La réponse est la seule à la contenir. */
export function useCreateAgent() {
  return useAgentsMutation((input: AgentInput) => api.post<IssuedKey>('/agents', input));
}

export function useUpdateAgent(id: string) {
  return useAgentsMutation((input: AgentInput) => api.patch<Agent>(`/agents/${id}`, input));
}

/** Coupe l'accès, tout de suite. */
export function useRevokeAgent() {
  return useAgentsMutation((id: string) => api.post<Agent>(`/agents/${id}/revoke`));
}

/** Efface l'agent et ce qu'il a laissé. */
export function useRemoveAgent() {
  return useAgentsMutation((id: string) => api.delete(`/agents/${id}`));
}

/** Qui demande à entrer. Rien n'est enregistré tant que la personne n'a pas répondu. */
export function useAgentRequest(request: string) {
  return useQuery({
    queryKey: queryKeys.agentRequest(request),
    queryFn: () => api.post<AgentRequest>('/agents/requests/read', { request }),
    enabled: request !== '',
    staleTime: Infinity,
  });
}

/** Laisse entrer l'agent. `redirect_to` : où renvoyer le navigateur. */
export function useAcceptAgent(request: string) {
  return useAgentsMutation((input: AgentInput) =>
    api.post<{ redirect_to: string }>('/agents/requests/accept', { request, ...input }),
  );
}

export function useRefuseAgent(request: string) {
  return useAgentsMutation(() =>
    api.post<{ redirect_to: string }>('/agents/requests/refuse', { request }),
  );
}

function useAgentsMutation<Input, Output>(mutationFn: (input: Input) => Promise<Output>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.agents }),
  });
}
