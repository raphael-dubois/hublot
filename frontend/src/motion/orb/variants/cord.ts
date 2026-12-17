/**
 * Variante « Corde » (entretien) : quand le recruteur parle, le trait vibre
 * comme une corde, bouts fixes, au lieu de voyager ; ses ventres suivent les
 * syllabes, et la corde penche doucement, comme l'intonation d'une phrase
 * (une idée tirée d'une étude vidéo). Au repos, il oscille à peine.
 */
import { LINE_HALF_WIDTH } from '../geometry';
import { FULL_REVEAL, breathingBlob } from '../poses';
import type { OrbVariant } from '../types';
import { standingWaveStroke } from './interviewShapes';

export const cordVariant: OrbVariant = {
  id: 'cord',
  label: 'Corde',
  description:
    'Entretien : le trait vibre sur place comme une corde, bouts fixes, au rythme des syllabes.',
  states: {
    idle: {
      pose: ({ t }) => ({
        stroke: standingWaveStroke({
          halfWidth: LINE_HALF_WIDTH - 2,
          amplitude: 5,
          modes: 2,
          phase: t * 1.4 + 1.2,
          overtone: 1.4,
          overtonePhase: t * 0.9,
        }),
        reveal: FULL_REVEAL,
        blob: breathingBlob(t),
        sparks: 0,
      }),
      still: { t: 0.2 },
    },
    speaking: {
      pose: ({ t, level }) => ({
        stroke: standingWaveStroke({
          halfWidth: LINE_HALF_WIDTH,
          amplitude: 4 + 18 * level,
          modes: 3,
          phase: t * 8.5,
          overtone: 1.5 + 5 * level,
          overtonePhase: t * 13.1,
          tilt: 0.05 * Math.sin(t * 0.7),
        }),
        reveal: FULL_REVEAL,
        blob: breathingBlob(t, 1 + 0.06 * level, 0.05 + 0.02 * level),
        sparks: 0,
      }),
      enter: 0.55,
      still: { t: 0.18, level: 0.55 },
    },
  },
};
