/**
 * S'entraîner à parler d'une compétence : sa dernière note en simulation, ce
 * qu'elle dit de la progression, et le bouton pour recommencer.
 */
import type { Skill } from '../../api/types';
import { ScoreLevel } from '../../components/ScoreLevel';
import { ButtonLink } from '../../design/components/Button';
import { MicIcon } from '../../design/components/icons';
import styles from './Skills.module.css';
import { practicePath, practiceSummary } from './skillText';

export function Practice({ skill: { name, practice } }: { skill: Skill }) {
  const summary = practice && practiceSummary(practice);
  return (
    <div className={styles.practice}>
      {practice && summary && (
        <div className={styles.practiceNote}>
          <ScoreLevel score={practice.last_score} best={practice.best_score} size="lg" />
          <div>
            <p>{summary.last}</p>
            {summary.past && <p className={styles.quiet}>{summary.past}</p>}
          </div>
        </div>
      )}
      <ButtonLink to={practicePath(name)} variant="secondary" icon={<MicIcon />}>
        M'entraîner
      </ButtonLink>
    </div>
  );
}

/** Dernière note, à côté d'un nom dans une liste. */
export function PracticeLevel({ practice }: Pick<Skill, 'practice'>) {
  if (!practice) return null;
  return (
    <span>
      <span className="visually-hidden">, dernière note en simulation : </span>
      <ScoreLevel score={practice.last_score} />
    </span>
  );
}
