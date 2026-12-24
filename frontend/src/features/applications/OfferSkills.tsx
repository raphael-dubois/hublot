/**
 * Compétences demandées par une annonce : ce que la personne a, et ce qui lui
 * manque **aujourd'hui**. L'analyse date du jour où l'annonce a été lue ; le
 * suivi, lui, connaît les compétences acquises depuis.
 */
import { Link } from 'react-router';
import { useSkills } from '../../api/skills';
import type { OfferSkill, SkillStatus } from '../../api/types';
import { SkillChips } from '../skills/SkillChips';
import styles from './Applications.module.css';

/** Précision utile à côté du nom, une seule au plus. */
function noteOf({ importance }: OfferSkill, status: SkillStatus): string | undefined {
  if (status === 'learning') return 'en cours';
  if (status === 'ignored') return 'écartée';
  return importance === 'nice_to_have' ? 'un plus' : undefined;
}

export function OfferSkills({ skills }: { skills: OfferSkill[] }) {
  const tracker = useSkills();
  if (skills.length === 0) return null;
  const today = new Map(tracker.data?.items.map((skill) => [skill.key, skill.status]));
  const chips = skills.map((skill) => {
    // Une candidature refermée ne compte plus dans le suivi : l'analyse suffit.
    const status = today.get(skill.key) ?? (skill.covered ? 'acquired' : 'to_learn');
    return {
      key: skill.key,
      name: skill.name,
      note: noteOf(skill, status),
      status,
      linked: today.has(skill.key),
    };
  });
  const groups = [
    { title: 'À développer', items: chips.filter(({ status }) => status !== 'acquired') },
    { title: 'Vous les avez', items: chips.filter(({ status }) => status === 'acquired') },
  ];

  return (
    <div className={styles.offerSkills}>
      <div className={styles.sectionHead}>
        <h3 className={styles.analysisListTitle}>Compétences demandées</h3>
        <Link to="/app/skills">Ouvrir mon suivi</Link>
      </div>
      <dl className={styles.offerSkillGroups}>
        {groups.map(
          ({ title, items }) =>
            items.length > 0 && (
              <div key={title} className={styles.offerSkillGroup}>
                <dt>{title}</dt>
                <dd>
                  <SkillChips label={title} skills={items} />
                </dd>
              </div>
            ),
        )}
      </dl>
    </div>
  );
}
