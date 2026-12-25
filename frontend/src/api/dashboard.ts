/**
 * Tableau de bord, progression et bilan de la recherche.
 */
import { useQuery } from '@tanstack/react-query';
import { api } from './client';
import { queryKeys } from './keys';
import type { Dashboard, ProgressStats, SearchReview } from './types';

export function useDashboard() {
  return useQuery({
    queryKey: queryKeys.dashboard,
    queryFn: ({ signal }) => api.get<Dashboard>('/dashboard', { signal }),
  });
}

export function useProgress() {
  return useQuery({
    queryKey: queryKeys.progress,
    queryFn: ({ signal }) => api.get<ProgressStats>('/stats/progress', { signal }),
  });
}

/** Quelles candidatures obtiennent un entretien. */
export function useSearchReview() {
  return useQuery({
    queryKey: queryKeys.searchReview,
    queryFn: ({ signal }) => api.get<SearchReview>('/stats/search', { signal }),
  });
}
