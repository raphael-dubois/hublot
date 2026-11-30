/**
 * Routes système : configuration publique du serveur (`GET /api/config`).
 */
import { useQuery } from '@tanstack/react-query';
import { api } from './client';
import { queryKeys } from './keys';
import type { AppConfig } from './types';

export function fetchConfig(signal?: AbortSignal): Promise<AppConfig> {
  return api.get<AppConfig>('/config', { signal, skipSessionGuard: true });
}

/** Configuration du serveur (LinkedIn, mode démo IA, bornes des entretiens). */
export function useConfig() {
  return useQuery({
    queryKey: queryKeys.config,
    queryFn: ({ signal }) => fetchConfig(signal),
    staleTime: 10 * 60_000,
  });
}
