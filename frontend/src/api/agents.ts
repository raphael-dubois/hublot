/**
 * Agents que la personne laisse entrer (contrat, section 4.18) : ceux qui sont reliés,
 * les mots qu'ils laissent, les recherches qu'ils proposent, et la demande d'un agent qui
 * frappe à la porte.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import { keepSearch } from './jobSearch';
import { queryKeys } from './keys';
import type {
  AcceptedProposal,
  Agent,
  AgentInput,
  AgentList,
  AgentRequest,
  AgentWord,
  IssuedKey,
  Paginated,
  SearchProposal,
} from './types';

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

/** Ce que les agents ont laissé, lu ou non, le plus récent d'abord. */
export function useAgentWords() {
  return useQuery({
    queryKey: queryKeys.agentWords,
    queryFn: ({ signal }) => api.get<Paginated<AgentWord>>('/agents/words', { signal }),
    // Un agent passe quand l'onglet est ailleurs.
    refetchOnWindowFocus: true,
  });
}

/**
 * La personne a lu ces mots. L'écran n'attend pas la réponse : au pire, un mot qui n'a
 * pas pu être marqué se représente à la prochaine lecture.
 */
export function useSeeWords() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) =>
      Promise.all(ids.map((id) => api.post(`/agents/words/${id}/seen`))),
    onMutate: async (ids) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.agentWords });
      const seen_at = new Date().toISOString();
      queryClient.setQueryData<Paginated<AgentWord>>(
        queryKeys.agentWords,
        (words) =>
          words && {
            ...words,
            items: words.items.map((word) =>
              ids.includes(word.id) ? { ...word, seen_at: word.seen_at ?? seen_at } : word,
            ),
          },
      );
    },
  });
}

/** Les recherches que les agents proposent, et celles que la personne a acceptées. */
export function useSearchProposals() {
  return useQuery({
    queryKey: queryKeys.searchProposals,
    queryFn: ({ signal }) => api.get<Paginated<SearchProposal>>('/agents/proposals', { signal }),
    refetchOnWindowFocus: true,
  });
}

/** La personne accepte : la recherche est enregistrée, puis lancée. */
export function useAcceptProposal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<AcceptedProposal>(`/agents/proposals/${id}/accept`),
    onSuccess: ({ search }) => keepSearch(queryClient, search),
    // Dépassée ou déjà répondue ailleurs : elle s'en va de l'écran.
    onError: () => void queryClient.invalidateQueries({ queryKey: queryKeys.searchProposals }),
  });
}

/** La personne refuse : rien ne change. */
export function useRefuseProposal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post(`/agents/proposals/${id}/refuse`),
    // Sans l'attendre : la ligne qui a posé la question doit encore être là pour répondre.
    onSettled: () => void queryClient.invalidateQueries({ queryKey: queryKeys.searchProposals }),
  });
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
