/**
 * Traduction d'une pose en attributs SVG. Fonction pure : le composant `Orb`
 * n'a plus qu'à recopier ces chaînes dans le DOM, sans rendu React.
 */
import { blobOutline, metaballBridge } from '../blob';
import { sparkPath } from '../shapes';
import { strokePaths } from '../stroke';
import type { OrbPose } from './types';

export interface OrbDrawing {
  /** Trait derrière la forme. */
  strokeBack: string;
  /** Trait devant la forme. */
  strokeFront: string;
  /** Les deux ronds de la forme et le pont qui les relie. */
  blobA: string;
  blobB: string;
  bridge: string;
  blobOpacity: number;
  /** Étincelles de la réussite. */
  sparks: string;
}

/** Dessin d'une pose à l'instant `t` (le contour organique de la forme dérive avec le temps). */
export function drawPose(pose: OrbPose, t: number): OrbDrawing {
  const { blob } = pose;
  const { front, back } = strokePaths(pose.stroke, pose.reveal);
  // Deux ronds confondus : un seul contour suffit.
  const merged =
    Math.hypot(blob.x2 - blob.x1, blob.y2 - blob.y1) < 0.05 && Math.abs(blob.r2 - blob.r1) < 0.05;
  return {
    strokeBack: back,
    strokeFront: front,
    blobA: blobOutline(blob.x1, blob.y1, blob.r1, blob.wobble, t, 0),
    blobB: merged ? '' : blobOutline(blob.x2, blob.y2, blob.r2, blob.wobble, t, 2.4),
    bridge: merged
      ? ''
      : metaballBridge(blob.x1, blob.y1, blob.r1 * 0.98, blob.x2, blob.y2, blob.r2 * 0.98),
    blobOpacity: blob.opacity,
    sparks: sparkPath({
      progress: pose.sparks,
      radius: Math.max(blob.r1, blob.r2),
      centerX: (blob.x1 + blob.x2) / 2,
      centerY: (blob.y1 + blob.y2) / 2,
    }),
  };
}
