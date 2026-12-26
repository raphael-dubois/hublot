/**
 * Géométrie du logo « La bulle », partagée par `LogoMark` et par les fichiers
 * `assets/logo*.svg`. Le test `logoArt.test.ts` vérifie que les deux restent
 * identiques : un seul dessin, deux usages.
 *
 * Construction (viewBox 512) : une bulle de dialogue ronde (centre 264, 246 ;
 * rayon extérieur 230, intérieur 178) avec une queue arrondie en bas à gauche,
 * un horizon droit en y = 250, un soleil plus qu'à moitié levé, une mer en deux
 * tons et un reflet. Les pièces de la scène débordent sous le cadre, dessiné en
 * dernier : aucun masque ni `clipPath`, donc aucun `id`.
 */

export const LOGO_VIEWBOX = '0 0 512 512';

/** Pièces adressables du logo (attribut `data-part`). */
export type LogoPart = 'sky' | 'sun' | 'seaDeep' | 'sea' | 'glint' | 'bubble';

export const LOGO_PATHS = {
  /** Ciel : demi-disque au-dessus de l'horizon. */
  sky: 'M74 250A190 190 0 0 1 454 250Z',
  /** Soleil : disque de rayon 86 dont le centre est 22 unités au-dessus de l'horizon. */
  sun: 'M181 250A86 86 0 1 1 347 250Z',
  /** Mer profonde : demi-disque sous l'horizon et intérieur de la queue. */
  seaDeep:
    'M454 250L74 250A190 190 0 0 0 94.5 332L96 339L81 432.5L186.5 421.5L193 422.5A190 190 0 0 0 454 250Z',
  /** Mer : disque décalé vers la droite, qui laisse un croissant profond à gauche. */
  sea: 'M112.5 250A169 169 0 0 0 451 250Z',
  /** Cadre : contour extérieur et contour intérieur (règle `evenodd`). */
  bubble:
    'M43.5 311.5A230 230 0 1 1 214 470.5Q185.5 462 155.5 466L62 479Q26.5 483.5 33 448L48.5 369Q54 339.5 43.5 311.5ZM102 319.5A178 178 0 1 1 205 414Q192 409 178 410.5L99 421.5Q91 422.5 92.5 414.5L105.5 346Q108 332 102 319.5Z',
} as const;

/**
 * Le même soleil, entier, pour la scène où il se lève (`LogoScene`) : à sa place
 * d'origine, la mer cache sa partie basse et l'on retrouve le logo.
 */
export const LOGO_SUN = { cx: 264, cy: 228, r: 86 } as const;

/** Décalage vertical du soleil pour une hauteur de 0 (il point) à 1 (posé sur l'eau). */
export function sunOffset(height: number): number {
  const bounded = Math.min(1, Math.max(0, height));
  return Math.round((70 - 134 * bounded) * 10) / 10;
}

/** Reflet du soleil sur la mer, juste sous l'horizon. */
export const LOGO_GLINT = { x: 287, y: 257, width: 78.5, height: 18, rx: 9 } as const;

/** Version une couleur : l'horizon devient une barre, le reflet descend sous elle. */
export const LOGO_MONO_HORIZON = { x: 86, y: 250, width: 356, height: 14 } as const;
export const LOGO_MONO_GLINT = { x: 287, y: 274, width: 78.5, height: 18, rx: 9 } as const;

/** Couleurs de la palette (DESIGN.md, section 2), en repli des jetons CSS. */
export const LOGO_COLORS = {
  sky: '#E4EEF1',
  sun: '#FFC933',
  seaDeep: '#134A62',
  sea: '#1B5E7B',
  glint: '#FFFFFF',
  bubble: '#10293A',
  bubbleOnDark: '#E8F0F2',
} as const;
