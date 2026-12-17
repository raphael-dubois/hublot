/**
 * Le recruteur à l'écran : son orbe (son tempérament, les étincelles de son
 * heure) et, sous elle, une courte étiquette en pastille (« À vous »,
 * « Lecture de votre réponse »), comme dans Claude Duet.
 *
 * Tout est décoratif : l'orbe et l'étiquette sont masquées aux lecteurs
 * d'écran, et l'appelant annonce l'état en phrase complète dans une région
 * `aria-live`. L'étiquette garde son dernier texte le temps de s'effacer.
 */
import { useState } from 'react';
import { Orb } from '../../../components/Orb';
import type { OrbState } from '../../../motion/orb/types';
import { type RecruiterOrb as RecruiterOrbSpec, recruiterOrbStyle } from './recruiterOrb';
import styles from './RecruiterOrb.module.css';

interface RecruiterOrbProps {
  orb: RecruiterOrbSpec;
  state: OrbState;
  caption?: string | null;
  getLevel?: () => number;
  /** Taille de référence en pixels ; l'orbe remplit ensuite la largeur du cadre. */
  size?: number;
  className?: string;
}

export function RecruiterOrb({
  orb,
  state,
  caption = null,
  getLevel,
  size = 304,
  className,
}: RecruiterOrbProps) {
  const [shown, setShown] = useState(caption);
  if (caption !== null && caption !== shown) setShown(caption);

  return (
    <div className={[styles.frame, className].filter(Boolean).join(' ')}>
      <Orb
        className={styles.orb}
        state={state}
        variant={orb.variant}
        tone="night"
        size={size}
        getLevel={getLevel}
        style={recruiterOrbStyle(orb)}
      />
      <span className={styles.caption} data-visible={caption !== null} aria-hidden="true">
        {shown}
      </span>
    </div>
  );
}
