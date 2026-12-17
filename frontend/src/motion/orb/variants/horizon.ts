/**
 * Variante « Horizon » (proposition) : elle relie l'orbe au logo et au hublot.
 * La forme est un soleil posé sur un horizon large et calme ; seule la partie
 * de l'horizon qui croise le soleil ondule avec la voix, comme dans
 * `Porthole`. En réfléchissant, le soleil glisse le long de l'horizon, comme
 * une marée ; à la réussite, il se lève ; en cas d'erreur, il s'abaisse.
 */
import { easeOutCubic, progress } from '../../math';
import { arcStroke, rippleStroke, waveStroke } from '../../shapes';
import { translateStroke } from '../../stroke';
import { BLOB_RADIUS } from '../geometry';
import { FULL_REVEAL, breathingBlob, donePose } from '../poses';
import type { OrbVariant } from '../types';

const HALF_WIDTH = 80;
const HORIZON_Y = 12;

export const horizonVariant: OrbVariant = {
  id: 'horizon',
  label: 'Horizon',
  description:
    'Proposition : un soleil posé sur un horizon large. Il glisse en réfléchissant, se lève à la réussite.',
  states: {
    idle: {
      pose: ({ t }) => ({
        stroke: waveStroke({
          halfWidth: HALF_WIDTH,
          amplitude: 1.4,
          cycles: 0.8,
          phase: t * 0.5,
          edge: 0.6,
          y: HORIZON_Y,
        }),
        reveal: FULL_REVEAL,
        blob: breathingBlob(t, 0.95, 0.03, 0, -2),
        sparks: 0,
      }),
    },
    speaking: {
      pose: ({ t, level }) => ({
        stroke: rippleStroke({
          halfWidth: HALF_WIDTH,
          swell: 0.8,
          ripple: 2 + 12 * level,
          spread: 0.12,
          cycles: 2.6,
          phase: t * 5.5,
          y: HORIZON_Y,
        }),
        reveal: FULL_REVEAL,
        blob: breathingBlob(t, 0.95 + 0.04 * level, 0.05, 0, -2),
        sparks: 0,
      }),
      still: { t: 0.3, level: 0.45 },
    },
    listening: {
      pose: ({ t, level }) => ({
        stroke: rippleStroke({
          halfWidth: HALF_WIDTH,
          swell: 0.6,
          ripple: 1 + 6 * level,
          spread: 0.2,
          cycles: 4,
          phase: t * 3,
          y: HORIZON_Y,
        }),
        reveal: FULL_REVEAL,
        // Le soleil s'incline un peu vers l'horizon pour écouter.
        blob: breathingBlob(t, 0.9, 0.03, 0, 3),
        sparks: 0,
      }),
      still: { t: 0.4, level: 0.5 },
    },
    thinking: {
      pose: ({ t }) => ({
        stroke: waveStroke({
          halfWidth: HALF_WIDTH,
          amplitude: 1.2,
          cycles: 1.3,
          phase: t * 1.4,
          edge: 0.6,
          y: HORIZON_Y,
        }),
        reveal: FULL_REVEAL,
        blob: breathingBlob(t, 0.85, 0.05, 18 * Math.sin(t * 0.8), -2 + 2 * Math.sin(t * 0.4)),
        sparks: 0,
      }),
      enter: 0.9,
      still: { t: 1 },
    },
    done: {
      pose: (context) => {
        const rise = -2 - 9 * easeOutCubic(progress(context.elapsed, 0, 0.7));
        const pose = donePose(context, rise);
        return {
          ...pose,
          stroke: waveStroke({
            halfWidth: HALF_WIDTH,
            amplitude: 0,
            cycles: 1,
            phase: 0,
            y: HORIZON_Y + 4,
          }),
          blob: { ...pose.blob, r1: BLOB_RADIUS, r2: BLOB_RADIUS },
        };
      },
      enter: 0.8,
    },
    error: {
      pose: ({ t, elapsed }) => {
        const sink = 6 * easeOutCubic(progress(elapsed, 0, 0.8));
        const shake = 3 * Math.sin(elapsed * 13) * Math.exp(-elapsed * 2.6);
        return {
          stroke: translateStroke(
            arcStroke({
              halfWidth: HALF_WIDTH - 6,
              rise: 3,
              swell: 0.5,
              phase: t,
              y: HORIZON_Y + 2,
            }),
            shake,
          ),
          reveal: FULL_REVEAL,
          blob: breathingBlob(t, 0.88, 0.025, shake, sink),
          sparks: 0,
        };
      },
      enter: 0.8,
    },
  },
};
