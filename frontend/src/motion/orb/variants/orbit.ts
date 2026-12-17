/**
 * Variante « Orbite » : en réfléchissant, le trait devient un anneau incliné
 * qui tourne autour de la forme, passant derrière elle en haut et devant en
 * bas ; la réussite passe par l'anneau avant de se poser en coche.
 */
import { orbitStroke } from '../../shapes';
import { FULL_REVEAL, breathingBlob, donePose, orbitVia } from '../poses';
import type { OrbVariant } from '../types';

export const orbitVariant: OrbVariant = {
  id: 'orbit',
  label: 'Orbite',
  description:
    'En réfléchissant, le trait tourne en anneau autour de la forme, comme une planète et sa lune.',
  states: {
    thinking: {
      pose: ({ t }) => ({
        stroke: orbitStroke({
          rx: 54,
          ry: 15,
          tilt: -0.32 + 0.08 * Math.sin(t * 0.5),
          rotation: Math.PI + t * 2.4,
          coverage: 0.96,
        }),
        reveal: FULL_REVEAL,
        blob: breathingBlob(t, 0.92),
        sparks: 0,
      }),
      enter: 0.9,
      still: { t: 0.5 },
    },
    done: {
      // La coche se pose à mi-transition : étincelles ensuite.
      pose: (context) => donePose(context, 0, 0.55),
      via: orbitVia,
      enter: 1.1,
    },
  },
};
