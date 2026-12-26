/**
 * Les nombres de la navigation, par page : ce qui attend un geste, rien d'autre.
 * Les offres nouvelles viennent de la recherche déjà chargée par la coque.
 */
import { useFollowUpsDue } from '../api/applications';
import { useJobSearch } from '../api/jobSearch';

export function useNavCounts(): Readonly<Record<string, number>> {
  const { data: search } = useJobSearch();
  const { data: followUps = 0 } = useFollowUpsDue();
  const news = search?.items.filter((offer) => offer.is_new && !offer.hidden).length ?? 0;
  return { '/app/offers': news, '/app/applications': followUps };
}
