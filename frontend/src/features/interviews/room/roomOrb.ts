/**
 * Ce que montre l'orbe du recruteur à chaque étape de la salle d'entretien
 * (fonction pure, testée) : son état et la courte étiquette en pastille
 * affichée sous elle. L'étiquette est décorative : la phrase complète
 * (« Claire réfléchit… ») est annoncée dans la région `aria-live` de la salle.
 */
import type { OrbState } from '../../../motion/orb/types';
import type { RoomPhase } from './roomMachine';

export interface RoomOrbInput {
  phase: RoomPhase;
  /** Le bilan est prêt (`POST /finish` a répondu) : la salle va s'effacer. */
  finished?: boolean;
  /** `POST /finish` a échoué : on peut réessayer. */
  finishFailed?: boolean;
}

export interface RoomOrbView {
  state: OrbState;
  /** Étiquette en pastille sous l'orbe, ou `null` pour aucune. */
  caption: string | null;
}

export function roomOrbView({
  phase,
  finished = false,
  finishFailed = false,
}: RoomOrbInput): RoomOrbView {
  switch (phase) {
    case 'speaking':
      return { state: 'speaking', caption: null };
    case 'ready':
      return { state: 'idle', caption: 'À vous' };
    case 'recording':
      // Rappel utile pendant toute la réponse : le micro est ouvert.
      return { state: 'listening', caption: 'Micro ouvert' };
    case 'sending':
      return { state: 'thinking', caption: 'Lecture de votre réponse' };
    case 'failed':
      return { state: 'error', caption: 'Réponse non envoyée' };
    case 'deliberating':
      if (finishFailed) return { state: 'error', caption: 'Bilan non disponible' };
      if (finished) return { state: 'done', caption: 'Bilan prêt' };
      return { state: 'thinking', caption: 'Bilan en préparation' };
    case 'intro':
    case 'review':
      return { state: 'idle', caption: null };
  }
}
