/**
 * Candidatures : liste filtrée, détail, création, modification (avec mise à
 * jour optimiste du statut pour le kanban), suppression et analyse IA.
 */
import {
  keepPreviousData,
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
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

export function useAnalyzeApplication() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<Application>(`/applications/${id}/analyze`),
    onSuccess: (application) => {
      queryClient.setQueryData(queryKeys.applications.detail(application.id), application);
      void queryClient.invalidateQueries({ queryKey: queryKeys.applications.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.aiSettings });
      invalidateInsights(queryClient);
    },
  });
}
