/**
 * « Le Pli », le signe des agents : une feuille au coin replié, qu'on a laissée là. Le
 * même pour tous, seul leur nom change. Il ne bouge jamais : quand la personne le voit,
 * l'agent est déjà reparti. « Le Mot », lui, est le signe de Hublot AI, qui répond.
 */
import styles from './AgentSign.module.css';

const LIGHT = 'M55 15C44 15 34 14 25 14C18 14 14 18 14 25C14 34 15 44 15 55Z';
const SHEET =
  'M15 55H-41A14 14 0 0 1 -55 41V-41A14 14 0 0 1 -41 -55H41A14 14 0 0 1 55 -41V15M55 15C44 15 34 14 25 14C18 14 14 18 14 25C14 34 15 44 15 55L55 15';

interface AgentSignProps {
  size: number;
  /** La lumière dans le pli : un agent a accès au compte. */
  lit?: boolean;
}

export function AgentSign({ size, lit = true }: AgentSignProps) {
  return (
    <svg
      className={styles.sign}
      data-lit={lit || undefined}
      viewBox="-70 -70 140 140"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
    >
      {lit && <path className={styles.light} d={LIGHT} />}
      <path className={styles.sheet} d={SHEET} strokeWidth={(1.5 * 140) / size} />
    </svg>
  );
}
