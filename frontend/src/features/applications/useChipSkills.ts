/**
 * Compétences demandées par une annonce, en étiquettes : ce que la personne a, et
 * ce qui lui manque **aujourd'hui**. L'analyse date du jour où l'annonce a été
 * lue ; le suivi, lui, connaît les compétences acquises depuis.
 */
import { useSkills } from '../../api/skills';
import type { OfferSkill, SkillStatus } from '../../api/types';
import type { ChipSkill } from '../skills/SkillChips';

/** Précision utile à côté du nom, une seule au plus. */
function noteOf({ importance }: OfferSkill, status: SkillStatus): string | undefined {
  if (status === 'learning') return 'en cours';
  if (status === 'ignored') return 'écartée';
  return importance === 'nice_to_have' ? 'un plus' : undefined;
}

export function useChipSkills(): (skill: OfferSkill) => ChipSkill {
  const tracker = useSkills();
  const today = new Map(tracker.data?.items.map((skill) => [skill.key, skill.status]));
  return (skill) => {
    // Une candidature refermée ne compte plus dans le suivi : l'analyse suffit.
    const status = today.get(skill.key) ?? (skill.covered ? 'acquired' : 'to_learn');
    return {
      key: skill.key,
      name: skill.name,
      note: noteOf(skill, status),
      status,
      linked: today.has(skill.key),
    };
  };
}
