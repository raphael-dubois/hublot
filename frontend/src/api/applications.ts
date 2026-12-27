/**
 * Candidatures : listes filtrées, facettes, détail, création, modification (avec
 * mise à jour optimiste du statut pour le kanban), suppression et analyse IA.
 */
import {
  type InfiniteData,
  keepPreviousData,
  type QueryClient,
  useInfiniteQuery,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { OPEN_STATUSES } from '../lib/enums';
import { api } from './client';
import { type ApplicationFilters, queryKeys } from './keys';
import type {
  Application,
  ApplicationCreate,
  ApplicationFacets,
  ApplicationPatch,
  ApplicationSummary,
  Paginated,
  SearchReview,
} from './types';

/** Les 200 premières candidatures qui respectent quelques filtres simples. */
export function useApplications(filters: ApplicationFilters = {}) {
  return useQuery({
    queryKey: queryKeys.applications.list(filters),
    queryFn: ({ signal }) =>
      api.get<Paginated<ApplicationSummary>>('/applications', {
        signal,
        query: { ...filters, view: 'summary', limit: 200 },
      }),
  });
}

/** Nombre de relances à faire aujourd'hui ou en retard (la navigation l'affiche). */
export function useFollowUpsDue() {
  return useQuery({
    queryKey: queryKeys.applications.followUpsDue,
    queryFn: ({ signal }) =>
      api.get<Paginated<ApplicationSummary>>('/applications', {
        signal,
        query: { follow_up: 'due', view: 'summary', limit: 1 },
      }),
    select: ({ total }) => total,
  });
}

/**
 * Candidatures proposées dans un menu : les 200 dernières modifiées, et celle
 * déjà choisie, même plus ancienne.
 */
export function useApplicationOptions(
  chosenId?: string | null,
): Pick<Application, 'id' | 'company' | 'job_title'>[] {
  const { data } = useApplications();
  const items = data?.items ?? [];
  const missing = data && chosenId && !items.some((a) => a.id === chosenId);
  const chosen = useApplication(missing ? chosenId : undefined);
  return missing && chosen.data ? [chosen.data, ...items] : items;
}

type Pages = InfiniteData<Paginated<ApplicationSummary>, number>;

/**
 * Candidatures filtrées, page par page. `query` : filtres et tri écrits comme
 * dans une adresse (`features/applications/filters.ts`).
 */
export function useApplicationPages(query: string, pageSize: number, enabled = true) {
  return useInfiniteQuery({
    queryKey: queryKeys.applications.pages(query, pageSize),
    queryFn: ({ pageParam, signal }) =>
      api.get<Paginated<ApplicationSummary>>('/applications', {
        signal,
        query: {
          ...Object.fromEntries(new URLSearchParams(query)),
          view: 'summary',
          limit: pageSize,
          offset: pageParam,
        },
      }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((sum, page) => sum + page.items.length, 0);
      return last.items.length > 0 && loaded < last.total ? loaded : undefined;
    },
    // Garde la liste affichée pendant qu'un nouveau filtre se charge.
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** Nombre de candidatures derrière chaque choix, avec les mêmes filtres. */
export function useApplicationFacets(query: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.applications.facets(query),
    queryFn: ({ signal }) =>
      api.get<ApplicationFacets>('/applications/facets', {
        signal,
        query: Object.fromEntries(new URLSearchParams(query)),
      }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useApplication(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.applications.detail(id ?? ''),
    queryFn: ({ signal }) => api.get<Application>(`/applications/${id ?? ''}`, { signal }),
    enabled: Boolean(id),
  });
}

/** Une candidature change : ses listes, et tout ce qui se lit dans les candidatures. */
export function invalidateApplications(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: queryKeys.applications.all });
  void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
  // Une offre dit quelle candidature la suit.
  void queryClient.invalidateQueries({ queryKey: queryKeys.jobSearches.all });
  invalidateInsights(queryClient);
}

function useInvalidateApplications() {
  const queryClient = useQueryClient();
  return () => invalidateApplications(queryClient);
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

type ListSnapshot = [readonly unknown[], Pages | undefined][];

export function useUpdateApplication() {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateApplications();
  return useMutation({
    mutationFn: ({ id, patch }: UpdateVariables) =>
      api.patch<Application>(`/applications/${id}`, patch),
    // Mise à jour optimiste : la carte change de colonne avant la réponse.
    onMutate: async ({ id, patch }): Promise<{ lists: ListSnapshot }> => {
      await queryClient.cancelQueries({ queryKey: queryKeys.applications.all });
      const lists = queryClient.getQueriesData<Pages>({
        queryKey: queryKeys.applications.pages(),
      });
      for (const [key, data] of lists) {
        if (!data) continue;
        queryClient.setQueryData<Pages>(key, {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            items: page.items.map((a) => (a.id === id ? { ...a, ...patch } : a)),
          })),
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

/** Bilan de la recherche : quelles candidatures obtiennent un entretien. */
export function useSearchReview() {
  return useQuery({
    queryKey: queryKeys.searchReview,
    queryFn: ({ signal }) => api.get<SearchReview>('/stats/search', { signal }),
  });
}

/** Ce qu'il faut savoir d'une candidature pour en faire lire l'annonce. */
export type OfferToRead = Pick<Application, 'id' | 'company' | 'updated_at'>;

/** Annonces à lire : ajoutées ou modifiées, sur une candidature en cours. */
export async function fetchOffersToRead(): Promise<OfferToRead[]> {
  const { items } = await api.get<Paginated<OfferToRead>>('/applications', {
    query: {
      analysis_todo: true,
      status: OPEN_STATUSES.join(','),
      view: 'summary',
      limit: 200,
    },
  });
  return items;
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
