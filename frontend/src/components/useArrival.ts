/**
 * Une notification arrive pendant que Hublot est ouvert : les pages concernées se
 * mettent à jour, et la coque le dit à qui ne voit pas la cloche.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { queryKeys } from '../api/keys';
import { useNotifications } from '../api/notifications';
import { frenchSpacing } from '../lib/typography';

/** Titre de la dernière notification arrivée depuis l'ouverture, tant qu'elle n'est pas lue. */
export function useArrival(): string {
  const queryClient = useQueryClient();
  const { data } = useNotifications();
  const latest = data?.items[0];
  /** Ce qui attendait déjà à l'ouverture n'arrive pas : la cloche le compte. */
  const [opening, setOpening] = useState<string>();
  if (data && opening === undefined) setOpening(latest?.created_at ?? '');
  const arrived =
    latest && opening !== undefined && latest.created_at > opening && latest.read_at === null
      ? latest
      : undefined;
  const id = arrived?.id;
  useEffect(() => {
    if (!id) return;
    void queryClient.invalidateQueries({ queryKey: queryKeys.jobSearches.all });
    void queryClient.invalidateQueries({ queryKey: queryKeys.priorities });
  }, [id, queryClient]);
  return arrived ? frenchSpacing(arrived.title) : '';
}
