/**
 * Client TanStack Query partagé : cache de l'état serveur, politique de
 * nouvelles tentatives et durée de fraîcheur des données.
 */
import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './client';

/** On ne réessaie que les erreurs passagères (réseau, 5xx), jamais une erreur métier. */
function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status !== 0 && error.status < 500) return false;
  return failureCount < 2;
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: shouldRetry,
        staleTime: 30_000,
        refetchOnWindowFocus: false,
      },
      mutations: { retry: false },
    },
  });
}
