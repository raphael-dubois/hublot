/**
 * Compétences demandées par une annonce : celles à développer, puis celles que la
 * personne a déjà.
 */
import { Link } from 'react-router';
import type { OfferSkill } from '../../api/types';
import { SkillChips } from '../skills/SkillChips';
import styles from './Applications.module.css';
import { useChipSkills } from './useChipSkills';

export function OfferSkills({ skills }: { skills: OfferSkill[] }) {
  const toChip = useChipSkills();
  if (skills.length === 0) return null;
  const chips = skills.map(toChip);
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
