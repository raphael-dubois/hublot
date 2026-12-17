/**
 * Variante « Point » (entretien), la plus proche de l'écoute de Claude Duet :
 * la forme se réduit à un point posé sur un horizon large et presque plat.
 * Avec la voix de la personne, l'horizon se ride autour du point, qui se
 * soulève un peu.
 */
import { rippleStroke } from '../../shapes';
import { FULL_REVEAL, breathingBlob } from '../poses';
import type { OrbVariant } from '../types';

const HORIZON_Y = 8;

export const pointVariant: OrbVariant = {
  id: 'point',
  label: 'Point',
  description:
    "Entretien : pour écouter, la forme se réduit à un point posé sur l'horizon, qui se ride avec votre voix.",
  states: {
    listening: {
      pose: ({ t, level }) => ({
        stroke: rippleStroke({
          halfWidth: 72,
          swell: 0.8,
          ripple: 1 + 8 * level,
          spread: 0.16,
          cycles: 3.4,
          phase: t * 4.6,
          y: HORIZON_Y,
        }),
        reveal: FULL_REVEAL,
        // Le point repose sur l'horizon et se soulève un peu avec la voix.
        blob: breathingBlob(t, 0.32 + 0.04 * level, 0.02, 0, HORIZON_Y - 14 - 6 * level),
        sparks: 0,
      }),
      enter: 0.8,
      still: { t: 0.4, level: 0.5 },
    },
  },
};
