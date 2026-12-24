/**
 * Compétences en étiquettes : un mur de noms courts, plus facile à parcourir
 * qu'une liste. Chacune ouvre sa fiche dans le suivi.
 */
import type { SkillStatus } from '../../api/types';
import styles from './SkillChips.module.css';
import { SkillLink } from './SkillLink';

export interface ChipSkill {
  key: string;
  name: string;
  status: SkillStatus;
  /** Un ou deux mots à côté du nom (« un plus », « en cours »). */
  note?: string;
  /** Faux quand la compétence n'est pas dans le suivi : elle n'a pas de fiche. */
  linked?: boolean;
}

export function SkillChips({ label, skills }: { label: string; skills: readonly ChipSkill[] }) {
  return (
    <ul className={styles.chips} aria-label={label}>
      {skills.map(({ key, name, status, note, linked = true }) => {
        const content = (
          <>
            {name}
            {note && <span className={styles.note}>, {note}</span>}
          </>
        );
        return (
          <li key={key}>
            {linked ? (
              <SkillLink skill={key} className={styles.chip} data-status={status}>
                {content}
              </SkillLink>
            ) : (
              <span className={styles.chip} data-status={status}>
                {content}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
