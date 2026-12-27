/**
 * Les nombres de la navigation, par page : ce qui attend un geste, rien d'autre.
 * Les offres nouvelles viennent de toutes les recherches enregistrées.
 */
import { useFollowUpsDue } from '../api/applications';
import { useJobSearches } from '../api/jobSearch';

export function useNavCounts(): Readonly<Record<string, number>> {
  const { data: searches } = useJobSearches();
  const { data: followUps = 0 } = useFollowUpsDue();
  const news = searches?.items.reduce((total, search) => total + search.new_offers, 0) ?? 0;
  return { '/app/offers': news, '/app/applications': followUps };
}
