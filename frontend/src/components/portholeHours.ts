/**
 * Les « heures du hublot » : palettes de ciel, de mer et de soleil (voir
 * DESIGN.md). Chaque type d'entretien correspond à une heure du jour.
 */
import type { MockKind } from '../api/types';

export type PortholeState = 'idle' | 'speaking' | 'listening' | 'thinking';
export type PortholeHour = 'morning' | 'noon' | 'afternoon' | 'evening' | 'dusk';

interface HourPalette {
  skyTop: string;
  skyHorizon: string;
  seaTop: string;
  seaBottom: string;
  sun: string;
  /** Hauteur du soleil au-dessus de l'horizon, de 0 (au ras de l'eau) à 1 (haut). */
  elevation: number;
  /** Position horizontale du soleil, de 0 (gauche) à 1 (droite). */
  sunX: number;
}

/** Palettes des heures (DESIGN.md, « Les heures du hublot »). */
export const HOURS: Record<PortholeHour, HourPalette> = {
  morning: {
    skyTop: '#f6d7a7',
    skyHorizon: '#fcebd2',
    seaTop: '#3d7a92',
    seaBottom: '#1f4f66',
    sun: '#ffc933',
    elevation: 0.3,
    sunX: 0.64,
  },
  noon: {
    skyTop: '#b9dce8',
    skyHorizon: '#e8f4f7',
    seaTop: '#1b6e8a',
    seaBottom: '#0e465c',
    sun: '#ffe68a',
    elevation: 0.82,
    sunX: 0.56,
  },
  afternoon: {
    skyTop: '#cfe0ea',
    skyHorizon: '#f2e6cf',
    seaTop: '#2d6e7e',
    seaBottom: '#164859',
    sun: '#ffd45c',
    elevation: 0.55,
    sunX: 0.7,
  },
  evening: {
    skyTop: '#f1c59b',
    skyHorizon: '#f8e0c1',
    seaTop: '#2f5f78',
    seaBottom: '#183d52',
    sun: '#ffb547',
    elevation: 0.22,
    sunX: 0.34,
  },
  dusk: {
    skyTop: '#b9a2c8',
    skyHorizon: '#f3c9a4',
    seaTop: '#26405f',
    seaBottom: '#152842',
    sun: '#ff9f5a',
    elevation: 0.06,
    sunX: 0.5,
  },
};

/** Heure associée à chaque type d'entretien. */
export const hourForKind: Record<MockKind, PortholeHour> = {
  hr: 'morning',
  technical: 'noon',
  mixed: 'afternoon',
  annual_review: 'evening',
  salary_negotiation: 'dusk',
};
