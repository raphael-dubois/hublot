/**
 * Variante « Écho » (entretien) : pour écouter, la forme se fait petite et le
 * trait se referme en anneau autour d'elle ; le bord de l'anneau se ride avec
 * la voix de la personne, comme l'eau autour d'une pierre (les rides du
 * hublot). À la réussite, l'anneau se dessine autour de la forme : la boucle
 * est bouclée.
 */
import { easeOutCubic, progress } from '../../math';
import { BLOB_RADIUS } from '../geometry';
import { FULL_REVEAL, breathingBlob, donePose } from '../poses';
import type { OrbVariant } from '../types';
import { ringStroke } from './interviewShapes';

export const echoVariant: OrbVariant = {
  id: 'echo',
  label: 'Écho',
  description:
    "Entretien : pour écouter, le trait se referme en anneau autour d'une forme plus petite, et se ride avec votre voix.",
  states: {
    listening: {
      pose: ({ t, level }) => ({
        stroke: ringStroke({
          radius: 40 + 7 * level,
          ripple: 0.4 + 3.4 * level,
          lobes: 3,
          phase: t * 3.4,
          start: -Math.PI / 2 + t * 0.3,
        }),
        reveal: FULL_REVEAL,
        blob: breathingBlob(t, 0.6 + 0.05 * level, 0.04),
        sparks: 0,
      }),
      enter: 0.8,
      still: { t: 0.5, level: 0.5 },
    },
    done: {
      pose: (context) => {
        const pose = donePose(context);
        const radius = BLOB_RADIUS + 4;
        return {
          ...pose,
          stroke: ringStroke({ radius, start: -Math.PI / 2 }),
          reveal: [0, easeOutCubic(progress(context.elapsed, 0.05, 0.6))],
        };
      },
      enter: 0.7,
    },
  },
};
