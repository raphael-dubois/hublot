/**
 * Variante « Point » (entretien), la plus proche de l'écoute de Claude Duet :
 * la forme se réduit à un point posé sur un horizon large et presque plat.
 * Avec la voix de la personne, une petite boucle s'enroule sur l'horizon, juste
 * à côté du point, grandit sur les mots appuyés et se déroule dans les
 * silences ; le point se soulève à peine. Une étude vidéo, partie de notre
 * orbe, a proposé ce geste presque tel quel.
 */
import { travellingLoopStroke } from '../../shapes';
import { FULL_REVEAL, breathingBlob } from '../poses';
import type { OrbVariant } from '../types';

const HORIZON_Y = 8;

export const pointVariant: OrbVariant = {
  id: 'point',
  label: 'Point',
  description:
    "Entretien : pour écouter, la forme se réduit à un point posé sur l'horizon ; une petite boucle s'y enroule avec votre voix.",
  states: {
    listening: {
      pose: ({ t, level }) => ({
        stroke: travellingLoopStroke({
          halfWidth: 80,
          position: 0.62 + 0.025 * Math.sin(t * 0.6),
          size: 1.5 + 13 * level,
          swell: 0.5,
          phase: t * 0.8,
          y: HORIZON_Y,
        }),
        reveal: FULL_REVEAL,
        // Le point repose sur l'horizon et se soulève à peine avec la voix.
        blob: breathingBlob(t, 0.36, 0.02, 0, HORIZON_Y - 13 - 2 * level),
        sparks: 0,
      }),
      enter: 0.8,
      still: { t: 0.4, level: 0.6 },
    },
  },
};
