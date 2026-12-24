/**
 * Filtres enregistrés des candidatures : une recherche gardée sous un nom.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import { queryKeys } from './keys';
import type { Paginated, SavedFilter } from './types';

export function useSavedFilters() {
  return useQuery({
    queryKey: queryKeys.savedFilters,
    queryFn: ({ signal }) => api.get<Paginated<SavedFilter>>('/saved-filters', { signal }),
  });
}

function useInvalidateSavedFilters() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.savedFilters });
}

/** Crée un filtre, ou modifie celui dont l'identifiant est donné. */
export function useSaveFilter() {
  const invalidate = useInvalidateSavedFilters();
  return useMutation({
    mutationFn: ({ id, ...fields }: { id?: string; name: string; query: string }) =>
      id
        ? api.patch<SavedFilter>(`/saved-filters/${id}`, fields)
        : api.post<SavedFilter>('/saved-filters', fields),
    // La liste est à jour quand l'enregistrement se termine : le filtre s'affiche actif aussitôt.
    onSuccess: invalidate,
  });
}

export function useDeleteSavedFilter() {
  const invalidate = useInvalidateSavedFilters();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/saved-filters/${id}`),
    onSuccess: invalidate,
  });
}
