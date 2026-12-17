/**
 * Briques de poses partagées par les variantes : la forme qui respire, le
 * trait entier, les poses de passage (spirale, anneau) et la coche.
 */
import { singleBlob, type BlobPose } from '../blob';
import { bump, easeOutCubic, progress } from '../math';
import { checkStroke, orbitStroke, spiralStroke } from '../shapes';
import type { OrbFrameContext, OrbPose } from './types';
import { BLOB_RADIUS } from './geometry';

/** Le trait entier est visible. */
export const FULL_REVEAL = [0, 1] as const;
/** Le trait est résorbé dans son dernier point (le centre d'une spirale). */
export const ABSORBED_REVEAL = [1, 1] as const;

/** Une forme qui respire lentement (une respiration toutes les 4 s environ). */
export function breathingBlob(t: number, scale = 1, wobble = 0.05, x = 0, y = 0): BlobPose {
  const breath = 1 + 0.018 * Math.sin(t * 1.55);
  return singleBlob(BLOB_RADIUS * scale * breath, x, y, wobble);
}

/** Pose de passage : le trait s'enroule en spirale sur la forme. */
export function spiralVia({ t }: OrbFrameContext): OrbPose {
  return {
    stroke: spiralStroke({ outer: 24, inner: 4, turns: 1.75, rotation: Math.PI + t * 2.4 }),
    reveal: FULL_REVEAL,
    blob: breathingBlob(t, 0.96, 0.045),
    sparks: 0,
  };
}

/** Pose de passage : le trait devient un anneau en orbite autour de la forme. */
export function orbitVia({ t }: OrbFrameContext): OrbPose {
  return {
    stroke: orbitStroke({
      rx: 52,
      ry: 14,
      tilt: -0.3,
      rotation: Math.PI + t * 2.6,
      coverage: 0.96,
    }),
    reveal: FULL_REVEAL,
    blob: breathingBlob(t, 0.92),
    sparks: 0,
  };
}

/** Progression des étincelles : de 0,38 s à 0,95 s après l'entrée, puis 0. */
function sparksAt(elapsed: number): number {
  const p = progress(elapsed, 0.38, 0.57);
  return p >= 1 ? 0 : p;
}

/**
 * La réussite : une coche se dessine sur la forme, qui gonfle un instant,
 * puis de petits traits rayonnent autour et se résorbent.
 *
 * `delay` (secondes) décale le tout quand l'état passe d'abord par une pose
 * de passage : la métamorphose dessine alors la coche, et les étincelles
 * n'arrivent qu'une fois la coche posée.
 */
export function donePose({ t, elapsed }: OrbFrameContext, y = 0, delay = 0): OrbPose {
  const since = elapsed - delay;
  const pop = bump(progress(since, 0.2, 0.6));
  return {
    stroke: checkStroke(1.05, 1, y + 1),
    reveal: [0, delay > 0 ? 1 : easeOutCubic(progress(since, 0.08, 0.45))],
    blob: breathingBlob(t, 1 + 0.07 * pop, 0.05, 0, y),
    sparks: sparksAt(since),
  };
}
