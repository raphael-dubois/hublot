/**
 * Ce qui sépare deux annonces, et ce qu'elles ont en commun. Fonctions pures : le
 * tableau se remplit sans IA.
 */
import type { Application, OfferSkill } from '../../../api/types';

/** Vrai si les deux disent la même chose, aux majuscules et aux accents près. */
export function sameText(first: string | null, second: string | null): boolean {
  if (first === null || second === null) return first === second;
  return first.trim().localeCompare(second.trim(), 'fr', { sensitivity: 'base' }) === 0;
}

/**
 * Vrai si l'on sait ce que l'annonce demande. Une analyse d'avant le suivi des
 * compétences n'en liste aucune : elle est à refaire.
 */
export function skillsKnown({ match_analysis, analysis_todo }: Application): boolean {
  return match_analysis !== null && (match_analysis.skills.length > 0 || !analysis_todo);
}

/** Compétences demandées par une seule des deux annonces, puis par les deux. */
export function splitSkills(first: readonly OfferSkill[], second: readonly OfferSkill[]) {
  const missingFrom = (others: readonly OfferSkill[]) => (skill: OfferSkill) =>
    !others.some(({ key }) => key === skill.key);
  return {
    first: first.filter(missingFrom(second)),
    second: second.filter(missingFrom(first)),
    both: first.flatMap((skill): OfferSkill[] => {
      const twin = second.find(({ key }) => key === skill.key);
      // « Un plus » seulement si aucune des deux ne l'exige.
      return twin ? [twin.importance === 'required' ? { ...skill, ...twin } : skill] : [];
    }),
  };
}

/** Comment nommer chaque annonce : deux postes de la même entreprise, par leur intitulé. */
export function offerNames(first: Application, second: Application): [string, string] {
  return sameText(first.company, second.company)
    ? [first.job_title, second.job_title]
    : [first.company, second.company];
}
