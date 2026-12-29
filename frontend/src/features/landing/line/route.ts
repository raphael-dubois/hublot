/**
 * Le trajet de la ligne, du bord gauche du héros jusqu'au bouton : elle traverse les
 * dessins un à un, de droite à gauche puis de gauche à droite, en tournant dans la
 * marge. Tout part de la place réelle des dessins dans la page. Fonctions pures.
 */
import { clamp } from '../../../motion/math';
import { DETOURS, type Drawing } from './drawings';
import { type Curve, Pen, placed, pointAt, reversed, toPath } from './pen';

/** Une boîte mesurée dans la page, en pixels depuis son coin haut gauche. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Stops {
  /** Largeur de la page. */
  width: number;
  detours: Box;
  steps: readonly { drawing: Drawing; box: Box }[];
  /** Le bouton que la ligne entoure à la fin. */
  goal: Box;
}

export interface Sun {
  x: number;
  y: number;
  radius: number;
  /** Longueur de ligne à partir de laquelle il se lève. */
  from: number;
}

/** Un tronçon de la ligne, d'un dessin au suivant. */
export interface Section {
  path: string;
  /** Longueur de ligne tracée avant lui. */
  from: number;
  length: number;
}

export interface Route {
  path: string;
  /** La même ligne, coupée à la sortie de chaque dessin. */
  sections: Section[];
  length: number;
  suns: Sun[];
  /** Longueur tracée d'emblée : les détours du héros. */
  opening: number;
  /** Repères `[longueur, point le plus bas atteint]`, du départ à l'arrivée. */
  marks: readonly (readonly [length: number, lowest: number])[];
}

/** Espace entre le bouton et la ligne qui l'entoure : l'anneau de focus y tient. */
const GOAL_GAP = 9;
/** La ligne avance un peu dans le dessin avant que son soleil se lève. */
const SUN_DELAY = 120;
const SAMPLES = 8;

/** Marge où passe la ligne, et rayon de ses virages, selon la largeur de la page. */
function turns(width: number) {
  return width < 760
    ? { margin: 9, radius: 26 }
    : { margin: Math.max(18, width * 0.022), radius: 64 };
}

export function buildRoute({ width, detours, steps, goal }: Stops): Route {
  const { margin, radius } = turns(width);
  const pen = new Pen(-20, detours.y + (DETOURS.ground * detours.width) / DETOURS.width);
  const suns: { at: number; x: number; y: number; radius: number }[] = [];

  const draw = (drawing: Drawing, box: Box, leftwards: boolean) => {
    const scale = box.width / drawing.width;
    const curves = placed(
      leftwards ? reversed(drawing.curves) : drawing.curves,
      box.x,
      box.y,
      scale,
    );
    const [x, y] = curves[0]!;
    pen.lineTo(x, y);
    suns.push({
      at: pen.curves.length,
      x: box.x + drawing.sun.x * scale,
      y: box.y + drawing.sun.y * scale,
      radius: drawing.sun.radius * scale,
    });
    for (const [, , ...rest] of curves) pen.curveTo(...rest);
  };

  /** Demi-tour dans la marge, pour reprendre plus bas, au bord `edge` du dessin suivant. */
  const turn = (side: 'left' | 'right', y: number, edge: number) => {
    const x = side === 'right' ? width - margin : margin;
    const out = side === 'right' ? -1 : 1;
    const bend = (from: number) =>
      clamp(Math.min(radius, (y - pen.y) / 2, Math.abs(x - from)), 6, radius);
    const [r, s, top] = [bend(pen.x), bend(edge), pen.y];
    pen
      .lineTo(x + out * r, top)
      .curveTo(x + out * r * 0.45, top, x, top + r * 0.45, x, top + r)
      .lineTo(x, y - s)
      .curveTo(x, y - s * 0.45, x + out * s * 0.45, y, x + out * s, y);
  };

  draw(DETOURS, detours, false);
  const cuts = [0, pen.curves.length];

  steps.forEach(({ drawing, box }, index) => {
    const ground = box.y + (drawing.ground * box.width) / drawing.width;
    const leftwards = index % 2 === 0;
    turn(leftwards ? 'right' : 'left', ground, leftwards ? box.x + box.width : box.x);
    draw(drawing, box, leftwards);
    cuts.push(pen.curves.length);
  });

  const [left, right] = [goal.x - GOAL_GAP, goal.x + goal.width + GOAL_GAP];
  const [top, bottom] = [goal.y - GOAL_GAP, goal.y + goal.height + GOAL_GAP];
  const [r, middle] = [(bottom - top) / 2, (top + bottom) / 2];
  const lastSide = steps.length % 2 === 0 ? 'right' : 'left';
  if (lastSide === 'left') {
    turn('left', top, left);
    pen.lineTo(right - r, top).arc(right - r, middle, r, -90, 90);
    pen.lineTo(left + r, bottom).arc(left + r, middle, r, 90, 270);
  } else {
    turn('right', top, right);
    pen.lineTo(left + r, top).arc(left + r, middle, r, -90, -270);
    pen.lineTo(right - r, bottom).arc(right - r, middle, r, 90, -90);
  }

  return measured(pen.curves, suns, cuts);
}

function measured(
  curves: readonly Curve[],
  suns: readonly { at: number; x: number; y: number; radius: number }[],
  cuts: readonly number[],
): Route {
  let length = 0;
  let lowest = curves[0]?.[1] ?? 0;
  const marks: [number, number][] = [[0, lowest]];
  const starts = curves.map((curve) => {
    const from = length;
    let [px, py] = pointAt(curve, 0);
    for (let i = 1; i <= SAMPLES; i += 1) {
      const [x, y] = pointAt(curve, i / SAMPLES);
      length += Math.hypot(x - px, y - py);
      lowest = Math.max(lowest, y);
      [px, py] = [x, y];
      marks.push([length, lowest]);
    }
    return from;
  });
  const reached = (curve: number | undefined) => starts[curve ?? curves.length] ?? length;
  return {
    path: toPath(curves),
    sections: cuts.map((cut, index) => ({
      path: toPath(curves.slice(cut, cuts[index + 1])),
      from: reached(cut),
      length: reached(cuts[index + 1]) - reached(cut),
    })),
    length,
    suns: suns.map(({ at, ...sun }) => ({ ...sun, from: reached(at) + SUN_DELAY })),
    opening: reached(cuts[1]),
    marks,
  };
}

/** Longueur de ligne tracée quand le regard est à la hauteur `y` de la page. */
export function reachedAt({ marks, opening }: Route, y: number): number {
  let [low, high] = [0, marks.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (marks[middle]![1] > y) high = middle;
    else low = middle + 1;
  }
  return Math.max(opening, marks[low - 1]?.[0] ?? 0);
}

/**
 * Avance le tracé vers `target` pendant `dt` secondes, de plus en plus doucement en
 * approchant. Les détours du titre (`opening`) gardent un trait régulier ; ensuite, la
 * ligne rattrape d'autant plus vite que le regard est loin, pour rester à l'écran même
 * quand on parcourt la page d'une traite.
 */
export function advance(drawn: number, target: number, dt: number, opening = 0): number {
  const gap = target - drawn;
  const distance = Math.abs(gap);
  if (distance < 0.6) return target;
  const pace = 3.4 * distance;
  const speed = drawn < opening ? Math.min(pace, 1400 + 0.9 * distance) : pace;
  return drawn + Math.sign(gap) * Math.min(distance, speed * dt);
}
