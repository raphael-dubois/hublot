/**
 * Variante « Hélice » (entretien) : le trait s'enroule autour de la forme
 * comme un ruban. À chaque tour, il passe devant puis derrière elle ; quand
 * le recruteur parle, l'hélice s'élargit avec la voix ; quand il réfléchit,
 * elle se resserre comme un ressort qui tourne sur lui-même.
 */
import { LINE_HALF_WIDTH } from '../geometry';
import { FULL_REVEAL, breathingBlob } from '../poses';
import type { OrbVariant } from '../types';
import { helixStroke } from './interviewShapes';

export const helixVariant: OrbVariant = {
  id: 'helix',
  label: 'Hélice',
  description:
    "Entretien : le trait s'enroule autour de la forme et passe derrière elle ; il s'élargit avec la voix.",
  states: {
    idle: {
      pose: ({ t }) => ({
        stroke: helixStroke({
          halfWidth: LINE_HALF_WIDTH - 2,
          amplitude: 14,
          cycles: 1.1,
          phase: t * 1.1,
          edge: 0.15,
        }),
        reveal: FULL_REVEAL,
        blob: breathingBlob(t),
        sparks: 0,
      }),
      still: { t: 0.8 },
    },
    speaking: {
      pose: ({ t, level }) => ({
        // Assez large pour envelopper la forme : le trait passe derrière elle.
        stroke: helixStroke({
          halfWidth: LINE_HALF_WIDTH + 2,
          amplitude: 20 + 18 * level,
          cycles: 1.25,
          phase: t * 4.2,
          edge: 0.08,
        }),
        reveal: FULL_REVEAL,
        blob: breathingBlob(t, 1 + 0.05 * level, 0.05 + 0.03 * level),
        sparks: 0,
      }),
      enter: 0.6,
      still: { t: 0.35, level: 0.5 },
    },
    thinking: {
      pose: ({ t }) => ({
        stroke: helixStroke({
          halfWidth: LINE_HALF_WIDTH - 18,
          amplitude: 15,
          cycles: 2.6,
          phase: t * 3.2,
          edge: 0.5,
        }),
        reveal: FULL_REVEAL,
        blob: breathingBlob(t, 0.94, 0.045),
        sparks: 0,
      }),
      enter: 0.9,
      still: { t: 0.4 },
    },
  },
};
