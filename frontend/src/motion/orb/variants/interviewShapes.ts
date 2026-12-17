/**
 * Formes du trait propres aux variantes de la salle d'entretien. Fonctions
 * pures, comme celles de `motion/shapes.ts` : mêmes paramètres, même trait,
 * toujours `STROKE_POINTS` points. Elles vivent ici, à côté des variantes qui
 * les utilisent, pour ne pas modifier le cœur de l'orbe.
 *
 * Unités du viewBox de l'orbe (de -100 à 100), y vers le bas.
 */
import { strokeFrom, type Stroke } from '../../stroke';

const TAU = Math.PI * 2;

export interface HelixOptions {
  /** Demi-largeur du trait. */
  halfWidth: number;
  /** Rayon de l'hélice (amplitude verticale au centre). */
  amplitude: number;
  /** Nombre de tours sur la largeur. */
  cycles: number;
  /** Rotation de l'hélice autour de son axe : la faire croître la fait tourner. */
  phase: number;
  /** Amplitude gardée aux extrémités (0 : bouts sur l'axe). */
  edge?: number;
  y?: number;
}

/**
 * Une hélice couchée qui s'enroule autour de la forme : à chaque tour, le
 * trait passe devant puis derrière elle (profondeur `cos θ`). Vue de face,
 * c'est une onde dont une moitié sur deux se cache derrière la forme.
 */
export function helixStroke({
  halfWidth,
  amplitude,
  cycles,
  phase,
  edge = 0.15,
  y = 0,
}: HelixOptions): Stroke {
  return strokeFrom((u) => {
    const theta = TAU * cycles * (u - 0.5) + phase;
    const envelope = edge + (1 - edge) * Math.sin(Math.PI * u);
    return [
      -halfWidth + 2 * halfWidth * u,
      y + amplitude * envelope * Math.sin(theta),
      Math.cos(theta),
    ];
  });
}

export interface StandingWaveOptions {
  halfWidth: number;
  /** Amplitude du mode fondamental. */
  amplitude: number;
  /** Nombre de ventres du mode fondamental (entier : les bouts restent fixes). */
  modes: number;
  /** Phase de la vibration (radians) : la faire croître fait vibrer la corde. */
  phase: number;
  /** Amplitude d'un second mode, plus fin, qui rend la vibration moins mécanique. */
  overtone?: number;
  overtonePhase?: number;
  /** Pente d'ensemble : la corde penche un peu, comme une intonation. */
  tilt?: number;
  y?: number;
}

/**
 * Une corde qui vibre : une onde stationnaire, bouts fixes, dont les ventres
 * montent et descendent sur place au lieu de voyager.
 */
export function standingWaveStroke({
  halfWidth,
  amplitude,
  modes,
  phase,
  overtone = 0,
  overtonePhase = 0,
  tilt = 0,
  y = 0,
}: StandingWaveOptions): Stroke {
  return strokeFrom((u) => {
    const x = -halfWidth + 2 * halfWidth * u;
    const fundamental = amplitude * Math.sin(Math.PI * modes * u) * Math.sin(phase);
    const second = overtone * Math.sin(Math.PI * (modes + 1) * u) * Math.sin(overtonePhase);
    return [x, y + fundamental + second + tilt * x];
  });
}

export interface RingOptions {
  /** Rayon moyen de l'anneau. */
  radius: number;
  /** Amplitude des rides qui parcourent l'anneau. */
  ripple?: number;
  /** Nombre de rides sur un tour. */
  lobes?: number;
  /** Déphasage des rides : le faire croître les fait tourner. */
  phase?: number;
  /** Angle du point de départ du trait (radians, 0 : à droite). */
  start?: number;
  /** Fraction du tour couverte (1 : anneau fermé). */
  coverage?: number;
  /** Aplatissement vertical (1 : rond). */
  squash?: number;
  x?: number;
  y?: number;
}

/**
 * Un anneau posé à plat autour de la forme, entièrement devant elle, dont le
 * bord peut onduler : des rides qui suivent la voix, comme sur l'eau. Deux
 * harmoniques qui tournent en sens contraire gardent le bord organique (une
 * seule donnerait un polygone régulier).
 */
export function ringStroke({
  radius,
  ripple = 0,
  lobes = 6,
  phase = 0,
  start = -Math.PI / 2,
  coverage = 1,
  squash = 1,
  x = 0,
  y = 0,
}: RingOptions): Stroke {
  return strokeFrom((u) => {
    const angle = start + TAU * coverage * u;
    const wave =
      (Math.sin(lobes * angle - phase) + 0.45 * Math.sin((lobes + 2) * angle + 0.8 * phase)) / 1.45;
    const r = radius + ripple * wave;
    return [x + Math.cos(angle) * r, y + Math.sin(angle) * r * squash];
  });
}
