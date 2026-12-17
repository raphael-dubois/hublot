/**
 * Les « glyphes » : de petits traits animés, cousins de celui de l'orbe, pour
 * les endroits où une orbe entière serait trop : l'indicateur de réflexion de
 * l'assistant (le trait écrit au lieu de trois points), le curseur du texte
 * qui arrive, l'erreur sans brutalité (le trait hésite puis retombe).
 *
 * Chaque glyphe est une fonction pure du temps (secondes) qui rend un trait de
 * `STROKE_POINTS` points et sa portion visible. Le composant `StrokeGlyph` ne
 * fait que le dessiner à chaque image ; la pose fixe du mouvement réduit est
 * celle d'un instant choisi (`still`).
 *
 * Coordonnées : chaque glyphe a sa propre boîte (`viewBox`), centrée en 0.
 */
import { clamp, easeInOutCubic, easeOutCubic, lerp, progress, smoothstep } from './math';
import {
  arcStroke,
  loopsStroke,
  spiralStroke,
  travellingLoopStroke,
  waveStroke,
} from './shapes';
import { lerpStroke, strokeFrom, strokePaths, type Stroke } from './stroke';

export interface GlyphPose {
  stroke: Stroke;
  /** Portion visible du trait (fractions de sa longueur). */
  reveal: readonly [number, number];
}

export interface GlyphDefinition {
  /** Identifiant stable, en anglais. */
  id: string;
  /** Nom affiché dans le Studio. */
  label: string;
  /** La pose à l'instant `t` (secondes depuis l'apparition). */
  pose: (t: number) => GlyphPose;
  /** Boîte du dessin (attribut `viewBox`). */
  viewBox: string;
  /** Proportions : largeur sur hauteur. */
  aspect: number;
  /** Épaisseur du trait, en unités de la boîte. */
  strokeWidth: number;
  /** Durée d'un glyphe qui s'arrête (erreur) ; absent : il tourne en boucle. */
  duration?: number;
  /** Instant de la pose fixe (mouvement réduit). */
  still: number;
}

const FULL = [0, 1] as const;

/** Le chemin SVG d'un glyphe à l'instant `t` (parties avant et arrière confondues). */
export function glyphPath(glyph: GlyphDefinition, t: number): string {
  const pose = glyph.pose(t);
  const { front, back } = strokePaths(pose.stroke, pose.reveal);
  return `${back}${front}`;
}

/** Une ligne droite, de -halfWidth à halfWidth. */
export function flatStroke(halfWidth: number, y = 0): Stroke {
  return strokeFrom((u) => [-halfWidth + 2 * halfWidth * u, y]);
}

/* ------------------------------------------------------------------ */
/* Indicateurs de réflexion (l'assistant prépare sa réponse)           */
/* ------------------------------------------------------------------ */

const TYPING_VIEWBOX = '-58 -16 116 32';
const TYPING_ASPECT = 116 / 32;
const TYPING_HALF = 46;

/** Cycle de l'écriture : le trait s'écrit, puis s'efface par le début. */
const WRITING_CYCLE = 2.6;

/**
 * « Écriture » : comme une plume, le trait écrit trois boucles cursives de
 * gauche à droite, puis s'efface par le début et recommence. C'est l'image la
 * plus proche du compagnon de Duet quand il réfléchit.
 */
export function writingGlyph(t: number): GlyphPose {
  const p = (((t % WRITING_CYCLE) + WRITING_CYCLE) % WRITING_CYCLE) / WRITING_CYCLE;
  const to = easeInOutCubic(clamp(p / 0.58));
  const from = easeInOutCubic(clamp((p - 0.62) / 0.38));
  return {
    stroke: loopsStroke({
      halfWidth: TYPING_HALF,
      loops: 3,
      size: 5.2,
      stretch: 1.3,
      slant: 0.25,
      phase: 0,
      y: 9,
    }),
    reveal: [from, Math.max(from, to)],
  };
}

/** « Défilé » : les boucles cursives défilent sans fin, comme l'orbe qui réfléchit. */
export function scrollingLoopsGlyph(t: number): GlyphPose {
  return {
    stroke: loopsStroke({
      halfWidth: TYPING_HALF,
      loops: 3,
      size: 5.2,
      stretch: 1.3,
      phase: -t * 3,
      y: 9,
    }),
    reveal: FULL,
  };
}

/** « Onde » : une onde courte et régulière, l'horizon qui respire. */
export function waveGlyph(t: number): GlyphPose {
  return {
    stroke: waveStroke({
      halfWidth: TYPING_HALF,
      amplitude: 5 + 1.2 * Math.sin(t * 1.3),
      cycles: 1.6,
      phase: t * 4.2,
      edge: 0.15,
    }),
    reveal: FULL,
  };
}

/** « Boucle » : une ligne calme que parcourt une petite boucle, d'un bout à l'autre. */
export function travellingLoopGlyph(t: number): GlyphPose {
  return {
    stroke: travellingLoopStroke({
      halfWidth: TYPING_HALF,
      position: 0.5 + 0.34 * Math.sin(t * 1.7),
      size: 5.5,
      swell: 0.8,
      phase: t,
      y: 6,
    }),
    reveal: FULL,
  };
}

/** « Spirale » : le trait s'enroule et se déroule sur place. */
export function spiralGlyph(t: number): GlyphPose {
  const breath = 0.5 - 0.5 * Math.cos(t * 2.2);
  return {
    stroke: spiralStroke({ outer: 12, inner: 2.5, turns: 1.6, rotation: t * 3.4 }),
    reveal: [lerp(0, 0.45, breath), 1],
  };
}

export const TYPING_GLYPHS: readonly GlyphDefinition[] = [
  {
    id: 'writing',
    label: 'Écriture',
    pose: writingGlyph,
    viewBox: TYPING_VIEWBOX,
    aspect: TYPING_ASPECT,
    strokeWidth: 4.2,
    still: WRITING_CYCLE * 0.45,
  },
  {
    id: 'scrolling',
    label: 'Défilé',
    pose: scrollingLoopsGlyph,
    viewBox: TYPING_VIEWBOX,
    aspect: TYPING_ASPECT,
    strokeWidth: 4.2,
    still: 0.3,
  },
  {
    id: 'wave',
    label: 'Onde',
    pose: waveGlyph,
    viewBox: TYPING_VIEWBOX,
    aspect: TYPING_ASPECT,
    strokeWidth: 4.2,
    still: 0.4,
  },
  {
    id: 'loop',
    label: 'Boucle',
    pose: travellingLoopGlyph,
    viewBox: TYPING_VIEWBOX,
    aspect: TYPING_ASPECT,
    strokeWidth: 4.2,
    still: 0,
  },
  {
    id: 'spiral',
    label: 'Spirale',
    pose: spiralGlyph,
    viewBox: '-16 -16 32 32',
    aspect: 1,
    strokeWidth: 3.6,
    still: 1.4,
  },
];

/** L'indicateur `id`, ou « Écriture » s'il est inconnu. */
export function getTypingGlyph(id: string): GlyphDefinition {
  return TYPING_GLYPHS.find((glyph) => glyph.id === id) ?? (TYPING_GLYPHS[0] as GlyphDefinition);
}

/* ------------------------------------------------------------------ */
/* Curseur du texte qui arrive                                         */
/* ------------------------------------------------------------------ */

/** Un trait court qui ondule au bout du texte en cours d'écriture, comme une plume. */
export function quillGlyph(t: number): GlyphPose {
  return {
    stroke: waveStroke({
      halfWidth: 9,
      amplitude: 2.2,
      cycles: 1,
      phase: t * 7,
      edge: 0.5,
    }),
    reveal: FULL,
  };
}

export const QUILL_GLYPH: GlyphDefinition = {
  id: 'quill',
  label: 'Plume',
  pose: quillGlyph,
  viewBox: '-12 -6 24 12',
  aspect: 2,
  strokeWidth: 2.6,
  still: 0.2,
};

/* ------------------------------------------------------------------ */
/* L'erreur sans brutalité                                             */
/* ------------------------------------------------------------------ */

const ERROR_VIEWBOX = '-30 -14 60 28';
const ERROR_HALF = 22;

/** La pose finale commune : un trait qui retombe doucement aux deux bouts. */
function droopStroke(): Stroke {
  return arcStroke({ halfWidth: ERROR_HALF, rise: 5, y: 3 });
}

/**
 * « Hésitation » : le trait commence une onde, ralentit, hésite (une
 * oscillation qui s'amortit), puis retombe aux deux bouts. Aucun tremblement :
 * le mouvement ne fait que perdre de l'élan.
 */
export function hesitationGlyph(t: number): GlyphPose {
  const draw = easeOutCubic(progress(t, 0, 0.45));
  // L'onde perd son élan : la phase avance de moins en moins vite.
  const phase = 5 * (1 - Math.exp(-t * 2.2));
  const amplitude = 4 * Math.exp(-Math.max(0, t - 0.3) * 2.4);
  const wave = waveStroke({
    halfWidth: ERROR_HALF,
    amplitude,
    cycles: 1.3,
    phase,
    edge: 0.4,
  });
  const fall = easeInOutCubic(progress(t, 0.7, 0.6));
  return { stroke: lerpStroke(wave, droopStroke(), fall), reveal: [0, draw] };
}

/** « Retombée » : une ligne droite se trace, puis retombe aux deux bouts. */
export function droopGlyph(t: number): GlyphPose {
  const draw = easeOutCubic(progress(t, 0, 0.4));
  const fall = easeInOutCubic(progress(t, 0.45, 0.6));
  return { stroke: lerpStroke(flatStroke(ERROR_HALF), droopStroke(), fall), reveal: [0, draw] };
}

/**
 * « Balancement » : le trait penche d'un côté puis de l'autre, de moins en
 * moins, comme une tête qui dit « non » sans insister, puis se pose, retombé.
 */
export function swayGlyph(t: number): GlyphPose {
  const draw = easeOutCubic(progress(t, 0, 0.35));
  const tilt = 0.16 * Math.sin(t * 7.5) * Math.exp(-t * 2.4) * smoothstep(0, 0.2, t);
  const fall = easeInOutCubic(progress(t, 0.6, 0.6));
  const line = strokeFrom((u) => {
    const x = -ERROR_HALF + 2 * ERROR_HALF * u;
    return [x, x * tilt];
  });
  return { stroke: lerpStroke(line, droopStroke(), fall), reveal: [0, draw] };
}

export const ERROR_GLYPHS: readonly GlyphDefinition[] = [
  {
    id: 'hesitate',
    label: 'Hésitation',
    pose: hesitationGlyph,
    viewBox: ERROR_VIEWBOX,
    aspect: 60 / 28,
    strokeWidth: 3.6,
    duration: 1.4,
    still: 1.4,
  },
  {
    id: 'droop',
    label: 'Retombée',
    pose: droopGlyph,
    viewBox: ERROR_VIEWBOX,
    aspect: 60 / 28,
    strokeWidth: 3.6,
    duration: 1.1,
    still: 1.1,
  },
  {
    id: 'sway',
    label: 'Balancement',
    pose: swayGlyph,
    viewBox: ERROR_VIEWBOX,
    aspect: 60 / 28,
    strokeWidth: 3.6,
    duration: 1.3,
    still: 1.3,
  },
];

/** L'erreur `id`, ou « Hésitation » si elle est inconnue. */
export function getErrorGlyph(id: string): GlyphDefinition {
  return ERROR_GLYPHS.find((glyph) => glyph.id === id) ?? (ERROR_GLYPHS[0] as GlyphDefinition);
}
