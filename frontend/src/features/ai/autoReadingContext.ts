/**
 * Ce que Hublot fait tout seul en ce moment, pour les écrans qui en parlent.
 * Hors de la coque (tests, salle d'entretien), il ne fait rien.
 */
import { createContext, useContext } from 'react';
import type { OfferToRead } from '../../api/applications';

export interface AutoReading {
  /** L'IA peut être appelée : une clé est enregistrée, ou le mode démo répond. */
  available: boolean;
  /** Hublot lance l'IA sans clic (réglage de la personne). */
  automatic: boolean;
  /** Annonce en cours de lecture, ou sur le point de l'être. */
  current: OfferToRead | null;
  /** Annonces que Hublot va lire, celle en cours comprise. */
  waiting: readonly OfferToRead[];
  /** Erreur qui a arrêté la lecture ; `null` si rien ne l'arrête. */
  error: unknown;
  /** Lit les annonces en attente : sans l'automatisme, ou après un arrêt. */
  start: () => void;
}

export const AutoReadingContext = createContext<AutoReading>({
  available: false,
  automatic: false,
  current: null,
  waiting: [],
  error: null,
  start: () => {},
});

export function useAutoReading(): AutoReading {
  return useContext(AutoReadingContext);
}
