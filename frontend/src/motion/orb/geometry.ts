/**
 * Proportions de l'orbe, en unités du viewBox (de -100 à 100), et ce qui
 * change avec sa taille à l'écran : plus elle est grande, plus le trait est
 * fin ; toute petite, elle se réduit à l'essentiel.
 */
import { clamp } from '../math';

/** `stage` : de l'air autour du cadre (la salle) ; `tight` : le cadre remplit la boîte. */
export type OrbFit = 'stage' | 'tight';

const HALF_VIEW: Record<OrbFit, number> = { stage: 100, tight: 70 };

/** Rayon du cadre. */
export const FRAME_RADIUS = 62;

/** Diamètre du cadre à l'écran, en pixels, pour une orbe de `size` pixels. */
export function frameDiameter(size: number, fit: OrbFit): number {
  return (size * FRAME_RADIUS) / HALF_VIEW[fit];
}

export function orbViewBox(fit: OrbFit): string {
  const half = HALF_VIEW[fit];
  return `${-half} ${-half} ${2 * half} ${2 * half}`;
}

export interface OrbDetail {
  /** Nombre de lignes d'eau, horizon compris. */
  lines: number;
  /** Épaisseur d'un trait de `width` unités, jamais trop fine pour l'écran. */
  hair: (width: number) => number;
}

/** Le plus grand nombre de lignes d'eau. */
export const MAX_WATER_LINES = 7;

export function orbDetail(size: number, fit: OrbFit): OrbDetail {
  const px = size > 0 ? size : 1;
  const scale = px / (2 * HALF_VIEW[fit]);
  const frame = frameDiameter(px, fit);
  const lines = frame >= 90 ? MAX_WATER_LINES : frame >= 40 ? 5 : frame >= 22 ? 3 : 2;
  const minPx = frame >= 90 ? 1.15 : frame >= 25 ? 1.25 : 1.35;
  const finer = clamp(Math.pow(118 / frame, 0.45), 0.5, 1);
  return { lines, hair: (width) => Math.max(width * finer, minPx / scale) };
}
