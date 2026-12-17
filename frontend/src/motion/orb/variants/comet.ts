/**
 * Variante « Comète » (entretien) : pour réfléchir, le trait se rétracte en un
 * arc court qui tourne autour de la forme sur une orbite inclinée, passant
 * derrière elle en haut. Plus discrète que l'anneau entier de « Orbite ».
 */
import { orbitStroke } from '../../shapes';
import { breathingBlob, donePose, orbitVia } from '../poses';
import type { OrbVariant } from '../types';

export const cometVariant: OrbVariant = {
  id: 'comet',
  label: 'Comète',
  description:
    'Entretien : pour réfléchir, un arc court tourne autour de la forme, passant derrière elle.',
  states: {
    thinking: {
      pose: ({ t }) => ({
        stroke: orbitStroke({
          rx: 50,
          ry: 16,
          tilt: -0.28,
          rotation: Math.PI + t * 3.1,
          coverage: 1,
        }),
        reveal: [0, 0.3 + 0.06 * Math.sin(t * 1.3)],
        blob: breathingBlob(t, 0.94),
        sparks: 0,
      }),
      enter: 0.9,
      still: { t: 0.25 },
    },
    done: {
      pose: (context) => donePose(context, 0, 0.55),
      via: orbitVia,
      enter: 1.1,
    },
  },
};
