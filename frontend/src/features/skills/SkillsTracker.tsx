/**
 * Suivi des compétences : à développer, en cours, puis acquises. Les plus
 * demandées par les annonces viennent d'abord (ordre donné par l'API).
 */
import { Link } from 'react-router';
import { useSkills } from '../../api/skills';
import type { Skill, SkillStatus } from '../../api/types';
import { EmptyState, ErrorState, LoadingState } from '../../design/components/States';
import { errorMessage } from '../../lib/errors';
import styles from './Skills.module.css';

const GROUPS: readonly { status: SkillStatus; title: string }[] = [
  { status: 'learning', title: 'En cours' },
  { status: 'to_learn', title: 'À développer' },
  { status: 'acquired', title: 'Acquises' },
];

/** « demandée par 3 annonces », ou rien quand aucune ne la demande. */
function demand({ offers }: Skill): string | null {
  if (offers.total === 0) return null;
  return `demandée par ${offers.total} annonce${offers.total > 1 ? 's' : ''}`;
}

export function SkillsTracker() {
  const skills = useSkills();
  if (skills.isPending) return <LoadingState label="Chargement de vos compétences…" />;
  if (skills.isError)
    return (
      <ErrorState message={errorMessage(skills.error)} onRetry={() => void skills.refetch()} />
    );
  if (skills.data.total === 0)
    return (
      <EmptyState title="Aucune compétence pour l'instant." hour="noon">
        Ajoutez les vôtres dans <Link to="/app/settings?section=profile">votre profil</Link>, ou
        collez le texte d'une annonce dans une candidature.
      </EmptyState>
    );
  return (
    <div className={styles.groups}>
      {GROUPS.map(({ status, title }) => {
        const items = skills.data.items.filter((skill) => skill.status === status);
        if (items.length === 0) return null;
        return (
          <section key={status} aria-labelledby={`skills-${status}`}>
            <h2 id={`skills-${status}`} className={styles.groupTitle}>
              {title}
            </h2>
            <ul className={styles.list}>
              {items.map((skill) => (
                <li key={skill.key} className={styles.item}>
                  <span className={styles.name}>{skill.name}</span>
                  <span className={styles.meta}>{demand(skill)}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
