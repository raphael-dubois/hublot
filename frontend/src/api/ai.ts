/**
 * Réglages IA : fournisseur (IA Hublot ou clé Gemini personnelle), clé
 * (jamais renvoyée, seuls ses 4 derniers caractères) et quota quotidien.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import { queryKeys } from './keys';
import type { AiSettings, AiSettingsInput } from './types';

export function useAiSettings() {
  return useQuery({
    queryKey: queryKeys.aiSettings,
    queryFn: ({ signal }) => api.get<AiSettings>('/ai/settings', { signal }),
  });
}

/** `PUT /api/ai/settings` : chaque nouvelle clé est testée par le serveur avant d'être enregistrée. */
export function useUpdateAiSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: AiSettingsInput) => api.put<AiSettings>('/ai/settings', input),
    onSuccess: (settings) => queryClient.setQueryData(queryKeys.aiSettings, settings),
  });
}

export function useDeleteAiKey() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.delete<AiSettings>('/ai/settings/key'),
    onSuccess: (settings) => queryClient.setQueryData(queryKeys.aiSettings, settings),
  });
}
