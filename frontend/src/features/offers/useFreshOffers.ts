/**
 * Les nouvelles offres, sans un clic : quand la personne revient dans Hublot
 * après une demi-journée, il cherche de nouveau. Un échec reste silencieux ici :
 * les offres d'avant sont gardées, et la page Offres dit ce qui s'est passé.
 */
import { useEffect } from 'react';
import { useJobSearch, useSearchOffers } from '../../api/jobSearch';

export function useFreshOffers(): void {
  const { data } = useJobSearch();
  const { mutate } = useSearchOffers();
  const due = data?.refresh_due ?? false;
  useEffect(() => {
    if (due) mutate(null);
  }, [due, mutate]);
}
