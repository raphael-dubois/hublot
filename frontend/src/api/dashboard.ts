/**
 * Tableau de bord, priorités du jour et progression.
 */
import { useQuery } from '@tanstack/react-query';
import { api } from './client';
import { queryKeys } from './keys';
import type { Dashboard, Priority, ProgressStats } from './types';

export function useDashboard() {
  return useQuery({
    queryKey: queryKeys.dashboard,
    queryFn: ({ signal }) => api.get<Dashboard>('/dashboard', { signal }),
  });
}

/** Actions utiles du jour : trois au plus, la plus utile d'abord. */
export function usePriorities() {
  return useQuery({
    queryKey: queryKeys.priorities,
    queryFn: ({ signal }) => api.get<{ items: Priority[] }>('/priorities', { signal }),
  });
}

export function useProgress() {
  return useQuery({
    queryKey: queryKeys.progress,
    queryFn: ({ signal }) => api.get<ProgressStats>('/stats/progress', { signal }),
  });
}
