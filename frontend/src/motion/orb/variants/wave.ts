/**
 * Variante de base « Onde » : elle définit tous les états. Les autres
 * variantes n'en redéfinissent que certains.
 *
 * - repos : une onde douce traverse la forme et dérive lentement ;
 * - parle : l'onde se resserre et s'amplifie avec la voix ;
 * - écoute : l'horizon se calme, seul son centre ondule avec le micro ;
 * - réfléchit : le trait écrit des boucles cursives qui défilent ;
 * - terminé : une coche se dessine, de petits traits rayonnent ;
 * - erreur : la forme fait « non » doucement, le trait retombe aux bouts.
 */
import { singleBlob } from '../../blob';
import { arcStroke, loopsStroke, rippleStroke, waveStroke } from '../../shapes';
import { translateStroke } from '../../stroke';
import { BLOB_RADIUS, LINE_HALF_WIDTH } from '../geometry';
import { FULL_REVEAL, breathingBlob, donePose } from '../poses';
import type { BaseOrbVariant } from '../types';

export const waveVariant: BaseOrbVariant = {
  id: 'wave',
  label: 'Onde',
  description:
    "Le trait reste une onde : il s'apaise, se resserre ou écrit, sans quitter la forme.",
  states: {
    idle: {
      pose: ({ t }) => ({
        stroke: waveStroke({
          halfWidth: LINE_HALF_WIDTH - 2,
          amplitude: 6.5,
          cycles: 1.15,
          phase: t * 0.8,
          edge: 0.35,
          tilt: 0.04 * Math.sin(t * 0.27),
          harmonic: 0.22,
          harmonicPhase: t * 0.55,
        }),
        reveal: FULL_REVEAL,
        blob: breathingBlob(t),
        sparks: 0,
      }),
      still: { t: 1.2 },
    },
    speaking: {
      pose: ({ t, level }) => ({
        stroke: waveStroke({
          halfWidth: LINE_HALF_WIDTH,
          amplitude: 3.5 + 13 * level,
          cycles: 2.1 + 0.8 * level,
          phase: t * 5.2,
          edge: 0.4,
          harmonic: 0.16,
          harmonicPhase: t * 3.1,
        }),
        reveal: FULL_REVEAL,
        blob: breathingBlob(t, 1 + 0.05 * level, 0.05 + 0.03 * level),
        sparks: 0,
      }),
      enter: 0.55,
      still: { t: 0.3, level: 0.45 },
    },
    listening: {
      pose: ({ t, level }) => ({
        stroke: rippleStroke({
          halfWidth: LINE_HALF_WIDTH + 2,
          swell: 1.6,
          ripple: 1.5 + 10 * level,
          spread: 0.17,
          cycles: 3.2,
          phase: t * 4,
          y: 2,
        }),
        reveal: FULL_REVEAL,
        blob: breathingBlob(t, 0.9 + 0.08 * level),
        sparks: 0,
      }),
      still: { t: 0.4, level: 0.5 },
    },
    thinking: {
      pose: ({ t }) => ({
        stroke: loopsStroke({
          halfWidth: LINE_HALF_WIDTH + 2,
          loops: 3,
          size: 14,
          stretch: 1.35,
          phase: -t * 2.4,
          y: 14,
        }),
        reveal: FULL_REVEAL,
        blob: singleBlob(
          BLOB_RADIUS * (1 + 0.02 * Math.sin(t * 2.1)),
          0,
          1.5 * Math.sin(t * 1.7),
          0.05,
        ),
        sparks: 0,
      }),
      enter: 0.8,
      still: { t: 0.35 },
    },
    done: {
      pose: (context) => donePose(context),
      enter: 0.6,
    },
    error: {
      pose: ({ t, elapsed }) => {
        // Un « non » de la tête, amorti en une seconde : jamais de secousse brutale.
        const shake = 3.5 * Math.sin(elapsed * 13) * Math.exp(-elapsed * 2.6);
        return {
          stroke: translateStroke(
            arcStroke({
              halfWidth: LINE_HALF_WIDTH - 10,
              rise: 6,
              swell: 0.8,
              phase: t * 0.9,
              y: 5,
            }),
            shake,
          ),
          reveal: FULL_REVEAL,
          blob: singleBlob(BLOB_RADIUS * 0.93, shake, 2, 0.025),
          sparks: 0,
        };
      },
      enter: 0.7,
    },
  },
};
