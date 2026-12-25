/**
 * Note sur 100 : un petit hublot où la mer monte avec elle, suivi du nombre, qui
 * donne la valeur exacte. Il dit la compatibilité d'une candidature dans une
 * liste, et la note d'une compétence, du bilan jusqu'au suivi.
 */
import type { CSSProperties } from 'react';
import styles from './ScoreLevel.module.css';

interface ScoreLevelProps {
  score: number | null;
  /** Meilleure note : un trait sur le hublot, comme la marque de la plus haute mer. */
  best?: number;
  /** `lg` pour une note qui se lit seule, et non dans une colonne. */
  size?: 'sm' | 'lg';
}

export function ScoreLevel({ score, best = 0, size = 'sm' }: ScoreLevelProps) {
  if (score === null)
    return (
      <span title="Pas encore analysée">
        <span aria-hidden="true">–</span>
        <span className="visually-hidden">Pas encore analysée</span>
      </span>
    );
  const style = { '--level': `${score}%`, '--best': `${best}%` } as CSSProperties;
  return (
    <span className={styles.level} data-size={size} style={style}>
      <span className={styles.porthole} data-best={best > score || undefined} aria-hidden="true" />
      <span className="tabular">{score}</span>
      <span className="visually-hidden">sur 100</span>
    </span>
  );
}
