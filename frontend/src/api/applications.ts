/**
 * Candidatures : liste filtrée, détail, création, modification (avec mise à
 * jour optimiste du statut pour le kanban), suppression et analyse IA.
 */
import {
  keepPreviousData,
  type QueryClient,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { isOneOf, OPEN_STATUSES } from '../lib/enums';
import { api } from './client';
import { type ApplicationFilters, queryKeys } from './keys';
import type { Application, ApplicationCreate, ApplicationPatch, Paginated } from './types';

export function useApplications(filters: ApplicationFilters = {}) {
  return useQuery({
    queryKey: queryKeys.applications.list(filters),
    queryFn: ({ signal }) =>
      api.get<Paginated<Application>>('/applications', {
        signal,
        query: { ...filters, limit: 200 },
      }),
    // Garde la liste affichée pendant qu'un nouveau filtre se charge.
    placeholderData: keepPreviousData,
  });
}

export function useApplication(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.applications.detail(id ?? ''),
    queryFn: ({ signal }) => api.get<Application>(`/applications/${id ?? ''}`, { signal }),
    enabled: Boolean(id),
  });
}

function useInvalidateApplications() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.applications.all });
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    invalidateInsights(queryClient);
  };
}

/** Ce que Hublot déduit des candidatures : compétences, priorités et bilan. */
export function invalidateInsights(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: queryKeys.skills });
  void queryClient.invalidateQueries({ queryKey: queryKeys.certifications });
  void queryClient.invalidateQueries({ queryKey: queryKeys.priorities });
  void queryClient.invalidateQueries({ queryKey: queryKeys.searchReview });
}

export function useCreateApplication() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateApplications();
  return useMutation({
    mutationFn: (input: ApplicationCreate) => api.post<Application>('/applications', input),
    onSuccess: (application) => {
      queryClient.setQueryData(queryKeys.applications.detail(application.id), application);
      invalidate();
    },
  });
}

interface UpdateVariables {
  id: string;
  patch: ApplicationPatch;
}

type ListSnapshot = [readonly unknown[], Paginated<Application> | undefined][];

export function useUpdateApplication() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateApplications();
  return useMutation({
    mutationFn: ({ id, patch }: UpdateVariables) =>
      api.patch<Application>(`/applications/${id}`, patch),
    // Mise à jour optimiste : la carte change de colonne avant la réponse.
    onMutate: async ({ id, patch }): Promise<{ lists: ListSnapshot }> => {
      await queryClient.cancelQueries({ queryKey: queryKeys.applications.all });
      const lists = queryClient.getQueriesData<Paginated<Application>>({
        queryKey: [...queryKeys.applications.all, 'list'],
      });
      for (const [key, data] of lists) {
        if (!data) continue;
        queryClient.setQueryData<Paginated<Application>>(key, {
          ...data,
          items: data.items.map((a) => (a.id === id ? { ...a, ...patch } : a)),
        });
      }
      return { lists };
    },
    onError: (_error, _variables, context) => {
      for (const [key, data] of context?.lists ?? []) queryClient.setQueryData(key, data);
    },
    onSuccess: (application) => {
      queryClient.setQueryData(queryKeys.applications.detail(application.id), application);
    },
    onSettled: invalidate,
  });
}

export function useDeleteApplication() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateApplications();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/applications/${id}`),
    onSuccess: (_data, id) => {
      queryClient.removeQueries({ queryKey: queryKeys.applications.detail(id) });
      invalidate();
      // Les notes et entretiens liés repassent à `application_id: null`.
      void queryClient.invalidateQueries({ queryKey: queryKeys.notes.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.realInterviews.all });
    },
  });
}

/** Ce qu'il faut savoir d'une candidature pour en faire lire l'annonce. */
export type OfferToRead = Pick<Application, 'id' | 'company' | 'status' | 'updated_at'>;

/** Annonces à lire : ajoutées ou modifiées, sur une candidature en cours. */
export async function fetchOffersToRead(): Promise<OfferToRead[]> {
  const { items } = await api.get<Paginated<OfferToRead>>('/applications', {
    query: { analysis_todo: true, view: 'summary', limit: 200 },
  });
  return items.filter((offer) => isOneOf(OPEN_STATUSES, offer.status));
}

export function useOffersToRead(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.applications.toRead,
    queryFn: fetchOffersToRead,
    enabled,
  });
}

const ANALYZE = ['applications', 'analyze'] as const;

export function useAnalyzeApplication() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: ANALYZE,
    mutationFn: (id: string) => api.post<Application>(`/applications/${id}/analyze`),
    onSuccess: (application) => {
      queryClient.setQueryData(queryKeys.applications.detail(application.id), application);
      void queryClient.invalidateQueries({ queryKey: queryKeys.applications.all });
      invalidateInsights(queryClient);
    },
  });
}

/** Vrai si une analyse de cette candidature est en cours. */
export function isAnalyzing(queryClient: QueryClient, id: string): boolean {
  const pending = queryClient
    .getMutationCache()
    .findAll({ mutationKey: ANALYZE, status: 'pending' });
  return pending.some(({ state }) => state.variables === id);
}

/**
 * Dernière analyse de cette candidature, lancée par la personne ou par Hublot :
 * en cours, réussie ou en échec. `undefined` si aucune n'a été lancée récemment.
 */
export function useLastAnalysis(id: string) {
  return useMutationState({
    filters: { mutationKey: ANALYZE, predicate: ({ state }) => state.variables === id },
    select: ({ state }) => ({ status: state.status, error: state.error }),
  }).at(-1);
}
