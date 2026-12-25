/**
 * Bibliothèque des formes du trait. Chaque fonction est pure : mêmes
 * paramètres, même trait. Les glyphes (`glyphs.ts`) les composent dans le temps.
 *
 * Unités du viewBox du glyphe, y vers le bas.
 */
import { smoothstep } from './math';
import { strokeFrom, type Stroke } from './stroke';

const TAU = Math.PI * 2;

export interface WaveOptions {
  /** Demi-largeur du trait. */
  halfWidth: number;
  /** Amplitude au centre. */
  amplitude: number;
  /** Nombre de périodes sur la largeur. */
  cycles: number;
  /** Déphasage (radians) : le faire varier avec le temps fait voyager l'onde. */
  phase: number;
  /** Amplitude gardée aux extrémités (0 : bouts à plat ; 1 : aucune atténuation). */
  edge?: number;
  /** Pente d'ensemble, pour un trait qui penche un peu, comme tracé à la main. */
  tilt?: number;
  /** Seconde harmonique, plus fine, qui rend l'onde moins mécanique. */
  harmonic?: number;
  harmonicPhase?: number;
  /** Décalage vertical. */
  y?: number;
}

/** Une onde qui traverse la forme (repos, parole). */
export function waveStroke({
  halfWidth,
  amplitude,
  cycles,
  phase,
  edge = 0.3,
  tilt = 0,
  harmonic = 0,
  harmonicPhase = 0,
  y = 0,
}: WaveOptions): Stroke {
  return strokeFrom((u) => {
    const x = -halfWidth + 2 * halfWidth * u;
    const envelope = edge + (1 - edge) * Math.sin(Math.PI * u);
    const centered = u - 0.5;
    const wave =
      Math.sin(TAU * cycles * centered + phase) +
      harmonic * Math.sin(TAU * cycles * 2.1 * centered - harmonicPhase);
    return [x, y + amplitude * envelope * wave + tilt * x];
  });
}

export interface LoopsOptions {
  halfWidth: number;
  /** Nombre de boucles sur la longueur. */
  loops: number;
  /** Rayon des boucles au centre. */
  size: number;
  /** Déphasage : le faire croître fait défiler les boucles. */
  phase: number;
  /** Étirement vertical des boucles (1 : rondes ; 1,4 : un « l » cursif). */
  stretch?: number;
  /** Inclinaison vers la droite, comme une écriture penchée. */
  slant?: number;
  /** Ligne de base (les boucles montent au-dessus). */
  y?: number;
}

/**
 * Une écriture cursive : une ligne de base d'où montent des boucles
 * (trochoïde), atténuées vers les bouts pour que la ligne y reste plate.
 */
export function loopsStroke({
  halfWidth,
  loops,
  size,
  phase,
  stretch = 1.2,
  slant = 0.2,
  y = 0,
}: LoopsOptions): Stroke {
  return strokeFrom((u) => {
    const envelope = smoothstep(0.02, 0.26, u) * smoothstep(0.02, 0.26, 1 - u);
    const b = size * envelope;
    const theta = TAU * loops * u + phase;
    const rise = b * stretch * (1 - Math.cos(theta));
    // Le trait recule en haut de la boucle (b · sin θ) : un « ℓ » cursif, pas une arche.
    const x = -halfWidth + 2 * halfWidth * u + b * Math.sin(theta) + slant * rise;
    return [x, y - rise];
  });
}

export interface TravellingLoopOptions {
  halfWidth: number;
  /** Position de la boucle le long de la ligne (0 à 1). */
  position: number;
  /** Taille de la boucle ; 0 : une ligne plate. */
  size: number;
  /** Légère ondulation de la ligne. */
  swell?: number;
  phase?: number;
  y?: number;
}

/** Une ligne plate que parcourt une petite boucle. */
export function travellingLoopStroke({
  halfWidth,
  position,
  size,
  swell = 0,
  phase = 0,
  y = 0,
}: TravellingLoopOptions): Stroke {
  const width = 0.14;
  return strokeFrom((u) => {
    const local = (u - position) / width;
    let x = -halfWidth + 2 * halfWidth * u;
    let dy = swell * Math.sin(TAU * 1.3 * u + phase);
    if (Math.abs(local) < 0.5) {
      const theta = TAU * (local + 0.5);
      const fade = Math.sin(Math.PI * (local + 0.5));
      x -= size * 1.1 * Math.sin(theta) * fade;
      dy -= size * (1 - Math.cos(theta)) * fade;
    }
    return [x, y + dy];
  });
}

export interface SpiralOptions {
  /** Rayon de départ (premier point du trait). */
  outer: number;
  /** Rayon d'arrivée (dernier point). */
  inner: number;
  turns: number;
  /** Rotation d'ensemble (radians). */
  rotation: number;
  /** Aplatissement vertical (1 : rond). */
  squash?: number;
  x?: number;
  y?: number;
}

/** Une spirale enroulée sur la forme : la pose des transitions. */
export function spiralStroke({
  outer,
  inner,
  turns,
  rotation,
  squash = 1,
  x = 0,
  y = 0,
}: SpiralOptions): Stroke {
  return strokeFrom((u) => {
    const r = outer + (inner - outer) * Math.pow(u, 0.85);
    const angle = rotation + TAU * turns * u;
    return [x + Math.cos(angle) * r, y + Math.sin(angle) * r * squash];
  });
}

export interface ArcOptions {
  halfWidth: number;
  /** Flèche de l'arc : positive, le milieu monte (un trait qui retombe aux bouts). */
  rise: number;
  swell?: number;
  phase?: number;
  y?: number;
}

/** Un arc doux, plus bas aux extrémités qu'au centre. */
export function arcStroke({ halfWidth, rise, swell = 0, phase = 0, y = 0 }: ArcOptions): Stroke {
  return strokeFrom((u) => {
    const centered = 2 * u - 1;
    return [
      -halfWidth + 2 * halfWidth * u,
      y - rise * (1 - centered * centered) + swell * Math.sin(TAU * 1.4 * u + phase),
    ];
  });
}
