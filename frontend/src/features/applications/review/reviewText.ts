/**
 * Ce que dit le bilan de la recherche : une conclusion prudente, puis les
 * groupes qui se comparent. Fonctions pures, pour garder l'écran court.
 */
import type { SearchGroup, SearchReview } from '../../../api/types';
import {
  applicationSourceInSentence,
  contractTypeInSentence,
  scoreLevelInSentence,
} from '../../../lib/labels';
import { frenchSpacing } from '../../../lib/typography';

/** Envois nécessaires pour un premier taux, comme dans l'API. */
const FIRST_REVIEW = 3;

export type Dimension = NonNullable<SearchReview['best']>['dimension'];

export function groupsOf(review: SearchReview, dimension: Dimension): SearchGroup<string>[] {
  const groups = {
    source: review.by_source,
    contract_type: review.by_contract_type,
    score: review.by_score,
  };
  return groups[dimension];
}

/** « 75 % », avec l'espace insécable. */
export function percent(rate: number): string {
  return `${rate}\u00a0%`;
}

/** Combien de candidatures envoyer avant un premier bilan ; `null` s'il est prêt. */
export function beforeFirstReview({ sent }: SearchReview): string | null {
  if (sent === 0) return `Un premier bilan après ${FIRST_REVIEW} candidatures envoyées.`;
  if (sent === FIRST_REVIEW - 1) return 'Encore une candidature à envoyer pour un premier bilan.';
  if (sent < FIRST_REVIEW)
    return `Encore ${FIRST_REVIEW - sent} candidatures à envoyer pour un premier bilan.`;
  return null;
}

/** La réponse à « qu'est-ce qui marche ? », et ce qui la justifie. */
export function conclusion(review: SearchReview): { title: string; detail: string } {
  const { best, interviews, sent, waiting } = review;
  const overall = percent(review.interview_rate ?? 0);
  const group = best && groupsOf(review, best.dimension).find(({ key }) => key === best.key);
  if (best && group)
    return {
      title: frenchSpacing(`Ce qui marche le mieux : ${IN_SENTENCE[best.dimension][best.key]}.`),
      detail: frenchSpacing(
        `${group.interviews} entretiens pour ${group.sent} candidatures : ${percent(group.rate ?? 0)}, contre ${overall} pour l'ensemble.`,
      ),
    };
  if (interviews === 0)
    return {
      title: "Pas encore d'entretien.",
      detail:
        waiting === 0
          ? `${sent} candidatures envoyées.`
          : `${waiting} candidature${waiting > 1 ? 's attendent' : ' attend'} encore une réponse.`,
    };
  return {
    title: 'Rien ne se détache nettement.',
    detail: `${interviews} entretien${interviews > 1 ? 's' : ''} pour ${sent} candidatures envoyées.`,
  };
}

const IN_SENTENCE: Record<Dimension, Record<string, string>> = {
  source: applicationSourceInSentence,
  contract_type: contractTypeInSentence,
  score: scoreLevelInSentence,
};

export interface Comparison {
  /** Groupes assez grands pour avoir un taux. */
  rated: SearchGroup<string>[];
  /** Groupes trop petits pour en avoir un. */
  few: SearchGroup<string>[];
  /** Candidatures dont l'information manque. */
  missing: number;
}

/**
 * Ce qui se compare dans une dimension, ou `null` si elle ne départage rien : il
 * faut deux taux, ou le groupe que la conclusion met en avant.
 */
export function comparison(review: SearchReview, dimension: Dimension): Comparison | null {
  const known = groupsOf(review, dimension).filter(({ key }) => key !== 'none');
  const rated = known.filter(({ rate }) => rate !== null);
  if (rated.length < 2 && review.best?.dimension !== dimension) return null;
  return {
    rated,
    few: known.filter(({ rate }) => rate === null),
    missing: groupsOf(review, dimension).find(({ key }) => key === 'none')?.sent ?? 0,
  };
}
