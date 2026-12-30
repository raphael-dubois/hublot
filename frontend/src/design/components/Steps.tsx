/**
 * Un parcours en étapes numérotées, pour ce qui se fait dans un ordre et en partie
 * ailleurs que dans Hublot : créer une clé Gemini, relier un agent.
 */
import type { ReactNode } from 'react';
import { CheckIcon } from './icons';
import styles from './Steps.module.css';

export type StepState = 'done' | 'current' | 'todo';

export function Steps({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ol className={styles.steps} aria-label={label}>
      {children}
    </ol>
  );
}

interface StepProps {
  number: number;
  state: StepState;
  title: string;
  children: ReactNode;
}

export function Step({ number, state, title, children }: StepProps) {
  return (
    <li
      className={styles.step}
      data-state={state}
      aria-current={state === 'current' ? 'step' : undefined}
    >
      <span className={styles.marker} aria-hidden="true">
        {state === 'done' ? <CheckIcon size={14} /> : number}
      </span>
      <div className={styles.body}>
        <p className={styles.title}>
          {title}
          {state === 'done' && <span className="visually-hidden"> (fait)</span>}
        </p>
        {children}
      </div>
    </li>
  );
}
