/**
 * Compatibilité d'une candidature dans une liste : un petit hublot où la mer
 * monte avec le score. Une colonne se lit d'un coup d'œil ; le nombre donne la
 * valeur exacte.
 */
import type { CSSProperties } from 'react';
import styles from './ScoreLevel.module.css';

export function ScoreLevel({ score }: { score: number | null }) {
  if (score === null)
    return (
      <span title="Pas encore analysée">
        <span aria-hidden="true">–</span>
        <span className="visually-hidden">Pas encore analysée</span>
      </span>
    );
  return (
    <span className={styles.level} style={{ '--level': `${score}%` } as CSSProperties}>
      <span className={styles.porthole} aria-hidden="true" />
      <span className="tabular">{score}</span>
      <span className="visually-hidden">sur 100</span>
    </span>
  );
}
