/**
 * Compatibilité d'une candidature : un petit hublot où la mer monte avec le score.
 * Une colonne se lit d'un coup d'œil ; le nombre donne la valeur exacte. En grand
 * (`lg`), pour en mettre deux face à face.
 */
import type { CSSProperties } from 'react';
import styles from './ScoreLevel.module.css';

interface ScoreLevelProps {
  score: number | null;
  size?: 'sm' | 'lg';
}

export function ScoreLevel({ score, size = 'sm' }: ScoreLevelProps) {
  if (score === null)
    return (
      <span title="Pas encore analysée">
        <span aria-hidden="true">–</span>
        <span className="visually-hidden">Pas encore analysée</span>
      </span>
    );
  return (
    <span
      className={styles.level}
      data-size={size}
      style={{ '--level': `${score}%` } as CSSProperties}
    >
      <span className={styles.porthole} aria-hidden="true" />
      <span className="tabular">{score}</span>
      <span className="visually-hidden">sur 100</span>
    </span>
  );
}
