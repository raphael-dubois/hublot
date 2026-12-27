/**
 * Les « heures du hublot » : chaque type d'entretien correspond à une heure du
 * jour (voir DESIGN.md). Elle donne au recruteur la couleur de son soleil, et à
 * un état vide la hauteur du soleil dans la bulle (`LogoScene`).
 */
import type { MockKind } from '../api/types';

export type PortholeHour = 'morning' | 'noon' | 'afternoon' | 'evening' | 'dusk';

interface Hour {
  sun: string;
  /** Hauteur du soleil au-dessus de l'horizon, de 0 (au ras de l'eau) à 1 (haut). */
  elevation: number;
}

export const HOURS: Record<PortholeHour, Hour> = {
  morning: { sun: '#ffc933', elevation: 0.45 },
  noon: { sun: '#ffe68a', elevation: 1 },
  afternoon: { sun: '#ffd45c', elevation: 0.75 },
  evening: { sun: '#ffb547', elevation: 0.25 },
  dusk: { sun: '#ff9f5a', elevation: 0 },
};

/** Heure associée à chaque type d'entretien. */
export const hourForKind: Record<MockKind, PortholeHour> = {
  hr: 'morning',
  technical: 'noon',
  mixed: 'afternoon',
  annual_review: 'evening',
  salary_negotiation: 'dusk',
};
