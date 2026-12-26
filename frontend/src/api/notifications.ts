/**
 * Notifications : ce que Hublot a à dire à la personne, dans toute l'application.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';
import { queryKeys } from './keys';
import type { NotificationsOverview } from './types';

const EVERY_MS = 5 * 60_000;

/** Relues à l'ouverture, au retour sur l'onglet, puis toutes les cinq minutes. */
export function useNotifications() {
  return useQuery({
    queryKey: queryKeys.notifications,
    queryFn: ({ signal }) => api.get<NotificationsOverview>('/notifications', { signal }),
    refetchOnWindowFocus: true,
    refetchInterval: EVERY_MS,
  });
}

/** Marque une notification comme lue ou, sans identifiant, toutes. */
export function useReadNotifications() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id?: string) => api.post('/notifications/read', id ? { ids: [id] } : {}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.notifications }),
  });
}
