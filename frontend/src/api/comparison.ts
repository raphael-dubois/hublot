/**
 * Avis de Hublot sur deux candidatures : le lire, le demander, et suivre une
 * demande en cours, même après avoir quitté la page.
 */
import { useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import { queryKeys } from './keys';
import type { OfferComparison } from './types';

interface SavedComparison {
  /** `null` tant que ces deux annonces n'ont pas été comparées. */
  comparison: OfferComparison | null;
}

export function useComparison(first: string | undefined, second: string | undefined) {
  return useQuery({
    queryKey: queryKeys.applications.comparison(first ?? '', second ?? ''),
    queryFn: ({ signal }) =>
      api.get<SavedComparison>('/applications/compare', { signal, query: { first, second } }),
    enabled: Boolean(first && second),
  });
}

/** Demande un avis. `last` : la dernière demande pour cette paire, s'il y en a une. */
export function useCompare(first: string, second: string) {
  const queryClient = useQueryClient();
  // La clé contient la paire, toujours dans le même ordre.
  const key = queryKeys.applications.comparison(first, second);
  const { mutate } = useMutation({
    mutationKey: key,
    mutationFn: () =>
      api.post<OfferComparison>('/applications/compare', { first_id: first, second_id: second }),
    onSuccess: async (comparison) => {
      // Une relecture partie avant l'avis rapporterait encore l'ancien.
      await queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData<SavedComparison>(key, { comparison });
    },
  });
  const last = useMutationState({
    filters: { mutationKey: key },
    select: ({ state }) => ({
      status: state.status,
      error: state.error,
      submittedAt: state.submittedAt,
    }),
  }).at(-1);
  const ask = () => {
    // Un seul avis à la fois pour une même paire.
    if (queryClient.isMutating({ mutationKey: key }) === 0) mutate();
  };
  return { ask, last };
}
