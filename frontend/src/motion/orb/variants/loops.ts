/**
 * Variante « Boucles », la plus proche du compagnon de Claude Duet :
 * - écoute : la forme se fait petite, une boucle parcourt l'horizon au rythme du micro ;
 * - réfléchit : le trait s'enroule en spirale et se résorbe, la forme se
 *   dédouble en deux ronds qui se recollent ;
 * - terminé : la spirale se déroule en coche.
 */
import { singleBlob, splitBlob } from '../../blob';
import { smoothstep } from '../../math';
import { spiralStroke, travellingLoopStroke } from '../../shapes';
import { BLOB_RADIUS, LINE_HALF_WIDTH } from '../geometry';
import { ABSORBED_REVEAL, FULL_REVEAL, donePose, spiralVia } from '../poses';
import type { OrbVariant } from '../types';

export const loopsVariant: OrbVariant = {
  id: 'loops',
  label: 'Boucles',
  description:
    "En réfléchissant, le trait s'enroule et la forme se dédouble ; en écoutant, une boucle parcourt l'horizon.",
  states: {
    listening: {
      pose: ({ t, level }) => ({
        stroke: travellingLoopStroke({
          halfWidth: LINE_HALF_WIDTH + 6,
          position: 0.5 + 0.3 * Math.sin(t * 0.9),
          size: 1.5 + 9 * level,
          swell: 0.9,
          phase: t * 0.8,
          y: 3,
        }),
        reveal: FULL_REVEAL,
        blob: singleBlob(BLOB_RADIUS * (0.6 + 0.06 * level), 0, -3, 0.05),
        sparks: 0,
      }),
      still: { t: 0.2, level: 0.6 },
    },
    thinking: {
      pose: ({ t, elapsed }) => {
        // Se sépare et se recolle toutes les 2,4 s ; l'axe tourne lentement. La forme ne
        // se dédouble qu'une fois la spirale avalée.
        const settled = smoothstep(0.9, 1.5, elapsed);
        const split = settled * smoothstep(0.12, 0.88, 0.5 - 0.5 * Math.cos(t * 2.6));
        return {
          stroke: spiralStroke({ outer: 24, inner: 4, turns: 1.75, rotation: Math.PI + t * 2.4 }),
          reveal: ABSORBED_REVEAL,
          blob: splitBlob(BLOB_RADIUS, split, -0.45 + 0.35 * Math.sin(t * 0.45), 0.05),
          sparks: 0,
        };
      },
      via: spiralVia,
      enter: 1.2,
      still: { t: 0.6 },
    },
    done: {
      // La coche se pose à mi-transition : étincelles ensuite.
      pose: (context) => donePose(context, 0, 0.55),
      via: spiralVia,
      enter: 1.1,
    },
  },
};
