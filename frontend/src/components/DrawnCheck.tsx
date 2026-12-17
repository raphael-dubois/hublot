/**
 * La coche de la confirmation, tracée d'un seul geste comme celle de l'orbe,
 * puis de petits traits Ciré qui rayonnent et se résorbent. CSS seulement :
 * elle se joue une fois, à son apparition (changer sa `key` pour la rejouer).
 *
 * Décorative : le message voisin dit ce qui a été fait (« Note enregistrée. »).
 * Couleur de la coche : `currentColor`. Mouvement réduit : la coche est
 * entière d'emblée, sans étincelles.
 */
import type { CSSProperties } from 'react';
import styles from './DrawnCheck.module.css';
import type { CheckVariant } from './motionVariants';

const RAYS = [0, 45, 90, 135, 180, 225, 270, 315] as const;

interface DrawnCheckProps {
  size?: number;
  /** Variantes comparées dans le Studio ; l'application emploie `sparks`. */
  variant?: CheckVariant;
  className?: string;
}

export function DrawnCheck({ size = 20, variant = 'sparks', className }: DrawnCheckProps) {
  return (
    <svg
      className={[styles.check, className].filter(Boolean).join(' ')}
      data-variant={variant}
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
    >
      {variant === 'sun' && <circle className={styles.sun} cx="16" cy="16" r="13" />}
      {variant === 'ring' && (
        <circle
          className={styles.ring}
          cx="16"
          cy="16"
          r="13.5"
          pathLength={1}
          transform="rotate(-90 16 16)"
        />
      )}
      <path className={styles.tick} d="M9.5 16.5L14 21L22.5 11.5" pathLength={1} />
      {variant === 'sparks' && (
        <g className={styles.sparks}>
          {RAYS.map((angle, index) => (
            <path
              key={angle}
              d={index % 2 === 0 ? 'M16 2.5V-0.5' : 'M16 3V1'}
              pathLength={1}
              style={{ '--angle': `${angle}deg` } as CSSProperties}
            />
          ))}
        </g>
      )}
    </svg>
  );
}
