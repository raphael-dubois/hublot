/**
 * Données personnelles (RGPD) : export de toutes les données et suppression
 * définitive du compte.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, download } from './client';
import { queryKeys } from './keys';

export function useExportAccount() {
  return useMutation({
    mutationFn: () => download('/account/export', 'hublot-export.json'),
  });
}

/** `DELETE /api/account` avec la confirmation exigée par le contrat. */
export function useDeleteAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.delete<void>('/account', { confirm: 'SUPPRIMER' }),
    onSuccess: () => {
      queryClient.removeQueries();
      queryClient.setQueryData(queryKeys.me, null);
    },
  });
}
