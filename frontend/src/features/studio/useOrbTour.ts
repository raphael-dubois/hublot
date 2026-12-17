/**
 * Parcours automatique des états de l'orbe, comme pendant un entretien :
 * repos, parle, écoute, réfléchit, parle, terminé, erreur, puis on recommence.
 * Sert aux démonstrations et aux enregistrements des transitions.
 */
import { useEffect, useState } from 'react';
import type { OrbState } from '../../motion/orb/types';

/** Étapes du parcours : état et durée en secondes. */
export const ORB_TOUR: readonly (readonly [OrbState, number])[] = [
  ['idle', 2.4],
  ['speaking', 4],
  ['listening', 3.6],
  ['thinking', 4.2],
  ['speaking', 2.6],
  ['done', 2.8],
  ['idle', 1.6],
  ['error', 2.6],
];

/** État courant du parcours quand `enabled`, sinon `fallback`. */
export function useOrbTour(enabled: boolean, fallback: OrbState): OrbState {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!enabled) return undefined;
    const duration = ORB_TOUR[step]?.[1] ?? 2;
    const timer = window.setTimeout(
      () => setStep((current) => (current + 1) % ORB_TOUR.length),
      duration * 1000,
    );
    return () => window.clearTimeout(timer);
  }, [enabled, step]);

  return enabled ? (ORB_TOUR[step]?.[0] ?? fallback) : fallback;
}
