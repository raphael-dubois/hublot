/**
 * Variante « Balance » (entretien) : pour délibérer, la forme se dédouble en
 * deux plateaux reliés par le trait, devenu fléau, qui pèsent le pour et le
 * contre : l'un monte quand l'autre descend, avec une ampleur qui varie.
 */
import { lerp, smoothstep } from '../../math';
import { waveStroke } from '../../shapes';
import { BLOB_RADIUS } from '../geometry';
import { FULL_REVEAL } from '../poses';
import type { OrbVariant } from '../types';

/** Demi-écart entre les deux plateaux, une fois séparés. */
const SPREAD = 31;
/** Hauteur maximale d'un plateau au-dessus ou au-dessous du fléau. */
const SWING = 7;

export const balanceVariant: OrbVariant = {
  id: 'balance',
  label: 'Balance',
  description:
    'Entretien : pour délibérer, la forme se dédouble en deux plateaux qui pèsent le pour et le contre.',
  states: {
    thinking: {
      pose: ({ t, elapsed }) => {
        // Les plateaux ne s'écartent qu'une fois la métamorphose engagée.
        const split = smoothstep(0.2, 1.1, elapsed);
        const weigh = Math.sin(t * 1.9) * (0.65 + 0.35 * Math.sin(t * 0.47)) * split;
        const radius = BLOB_RADIUS * lerp(1, 0.6, split);
        const height = SWING * weigh;
        return {
          stroke: waveStroke({
            halfWidth: 58,
            amplitude: 1,
            cycles: 1,
            phase: t * 0.8,
            edge: 1,
            tilt: -(SWING / SPREAD) * weigh,
          }),
          reveal: FULL_REVEAL,
          blob: {
            x1: -SPREAD * split,
            y1: height,
            r1: radius,
            x2: SPREAD * split,
            y2: -height,
            r2: radius * lerp(1, 0.94, split),
            wobble: 0.05,
            opacity: 1,
          },
          sparks: 0,
        };
      },
      enter: 1,
      still: { t: 0.6 },
    },
  },
};
