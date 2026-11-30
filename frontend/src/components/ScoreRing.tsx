/**
 * Jauge de score : le cadre du hublot se remplit en arc, de 0 à 100, et le
 * score s'affiche au centre (voix Spectral). Avec `animate`, l'arc se remplit
 * une fois au montage ; c'est le moment orchestré de l'écran des résultats.
 */
import type { CSSProperties } from 'react';
import styles from './ScoreRing.module.css';

interface ScoreRingProps {
  score: number;
  /** Largeur en pixels (la jauge est carrée). */
  size?: number;
  animate?: boolean;
  tone?: 'light' | 'night';
  /** Texte pour les lecteurs d'écran ; par défaut « Score : N sur 100 ». */
  label?: string;
}

const RADIUS = 52;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export function ScoreRing({
  score,
  size = 96,
  animate = false,
  tone = 'light',
  label,
}: ScoreRingProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const offset = CIRCUMFERENCE * (1 - clamped / 100);
  const style = { '--circumference': CIRCUMFERENCE, '--offset': offset } as CSSProperties;

  return (
    <svg
      className={styles.ring}
      data-tone={tone}
      data-animate={animate || undefined}
      width={size}
      height={size}
      viewBox="0 0 120 120"
      role="img"
      aria-label={label ?? `Score : ${clamped} sur 100`}
      style={style}
    >
      <circle className={styles.track} cx="60" cy="60" r={RADIUS} />
      <circle
        className={styles.arc}
        cx="60"
        cy="60"
        r={RADIUS}
        strokeDasharray={CIRCUMFERENCE}
        strokeDashoffset={offset}
        transform="rotate(-90 60 60)"
      />
      <text className={styles.value} x="60" y="60" textAnchor="middle" dominantBaseline="central">
        {clamped}
      </text>
    </svg>
  );
}
