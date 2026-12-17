/**
 * Proportions de l'orbe, en unités du viewBox (de -100 à 100). Elles
 * reprennent celles du compagnon de Claude Duet : un disque de fond à peine
 * visible, une forme d'un tiers de son diamètre, un trait deux fois plus large
 * que la forme.
 */

export const ORB_VIEWBOX = '-100 -100 200 200';
export const ORB_VIEW_SIZE = 200;

/** Disque de fond. */
export const DISC_RADIUS = 96;
/** Rayon de la forme au repos. */
export const BLOB_RADIUS = 34;
/** Demi-largeur du trait au repos. */
export const LINE_HALF_WIDTH = 64;
/** Épaisseur du trait à grande taille. */
export const STROKE_WIDTH = 7.5;
/** Épaisseur minimale à l'écran, en pixels : le trait reste lisible en petit. */
export const MIN_STROKE_PX = 1.75;

/** Épaisseur du trait (unités du viewBox) pour une orbe de `size` pixels. */
export function strokeWidthFor(size: number): number {
  if (!(size > 0)) return STROKE_WIDTH;
  return Math.max(STROKE_WIDTH, (MIN_STROKE_PX * ORB_VIEW_SIZE) / size);
}
