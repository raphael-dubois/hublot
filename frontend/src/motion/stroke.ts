/**
 * Le trait : une suite de `STROKE_POINTS` points (x, y, profondeur), toujours
 * le même nombre, pour que deux formes s'interpolent point à point. C'est ce
 * qui permet la métamorphose continue d'un état à l'autre : une onde devient
 * des boucles, une spirale, une coche, sans jamais être coupée.
 *
 * La profondeur `z` vaut 1 devant la forme et -1 derrière : un anneau en
 * orbite passe ainsi derrière la forme en haut et devant en bas.
 *
 * Coordonnées : unités du viewBox de l'orbe (de -100 à 100, centre en 0).
 */
import { clamp } from './math';

/** Nombre de points d'un trait. Assez pour trois boucles cursives bien rondes. */
export const STROKE_POINTS = 128;

/** Points à plat : `[x0, y0, z0, x1, y1, z1, …]`. */
export type Stroke = Float32Array;

export type StrokePoint = readonly [x: number, y: number, z?: number];

export function createStroke(points = STROKE_POINTS): Stroke {
  return new Float32Array(points * 3);
}

export function pointCount(stroke: Stroke): number {
  return stroke.length / 3;
}

/** Construit un trait en échantillonnant `fn(u)` pour u de 0 à 1 inclus. */
export function strokeFrom(
  fn: (u: number, index: number) => StrokePoint,
  points = STROKE_POINTS,
): Stroke {
  const stroke = createStroke(points);
  for (let i = 0; i < points; i += 1) {
    const [x, y, z = 1] = fn(points === 1 ? 0 : i / (points - 1), i);
    stroke[i * 3] = x;
    stroke[i * 3 + 1] = y;
    stroke[i * 3 + 2] = z;
  }
  return stroke;
}

/**
 * Rééchantillonne une ligne brisée en `points` points également espacés le
 * long du tracé (une coche, par exemple, dont les deux branches n'ont pas la
 * même longueur).
 */
export function resamplePolyline(vertices: readonly StrokePoint[], points = STROKE_POINTS): Stroke {
  const stroke = createStroke(points);
  const first = vertices[0];
  if (!first) return stroke;
  const lengths = [0];
  for (let i = 1; i < vertices.length; i += 1) {
    const a = vertices[i - 1] ?? first;
    const b = vertices[i] ?? a;
    lengths.push((lengths[i - 1] ?? 0) + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = lengths.at(-1) ?? 0;
  let segment = 1;
  for (let i = 0; i < points; i += 1) {
    const target = points === 1 ? 0 : (total * i) / (points - 1);
    while (segment < vertices.length - 1 && (lengths[segment] ?? 0) < target) segment += 1;
    const a = vertices[segment - 1] ?? first;
    const b = vertices[segment] ?? a;
    const start = lengths[segment - 1] ?? 0;
    const span = (lengths[segment] ?? start) - start;
    const t = span > 0 ? clamp((target - start) / span) : 0;
    stroke[i * 3] = a[0] + (b[0] - a[0]) * t;
    stroke[i * 3 + 1] = a[1] + (b[1] - a[1]) * t;
    stroke[i * 3 + 2] = (a[2] ?? 1) + ((b[2] ?? 1) - (a[2] ?? 1)) * t;
  }
  return stroke;
}

/** Interpolation point à point entre deux traits de même taille. */
export function lerpStroke(
  from: Stroke,
  to: Stroke,
  t: number,
  out = createStroke(pointCount(from)),
): Stroke {
  if (from.length !== to.length) {
    throw new Error(`Strokes differ in size: ${from.length / 3} and ${to.length / 3} points`);
  }
  for (let i = 0; i < from.length; i += 1) {
    const a = from[i] ?? 0;
    out[i] = a + ((to[i] ?? 0) - a) * t;
  }
  return out;
}

/** Déplace tout le trait de (dx, dy), sur place. */
export function translateStroke(stroke: Stroke, dx: number, dy = 0): Stroke {
  for (let i = 0; i < stroke.length; i += 3) {
    stroke[i] = (stroke[i] ?? 0) + dx;
    stroke[i + 1] = (stroke[i + 1] ?? 0) + dy;
  }
  return stroke;
}

/** Longueur du tracé (projection à l'écran, la profondeur est ignorée). */
export function strokeLength(stroke: Stroke): number {
  let length = 0;
  for (let i = 3; i < stroke.length; i += 3) {
    length += Math.hypot(
      (stroke[i] ?? 0) - (stroke[i - 3] ?? 0),
      (stroke[i + 1] ?? 0) - (stroke[i - 2] ?? 0),
    );
  }
  return length;
}

/**
 * Garde la portion du trait comprise entre `from` et `to` (fractions de sa
 * longueur). C'est ainsi que le trait se dessine (`to` grandit) ou s'efface
 * (`from` rattrape `to`). Renvoie des points à plat, en nombre variable.
 */
export function trimStroke(stroke: Stroke, from: number, to: number): number[] {
  const start = clamp(Math.min(from, to));
  const end = clamp(Math.max(from, to));
  const count = pointCount(stroke);
  if (count < 2 || end - start < 1e-4) return [];
  if (start <= 0 && end >= 1) return Array.from(stroke);

  const total = strokeLength(stroke);
  const startLength = start * total;
  const endLength = end * total;
  const points: number[] = [];
  let travelled = 0;
  for (let i = 1; i < count; i += 1) {
    const ax = stroke[(i - 1) * 3] ?? 0;
    const ay = stroke[(i - 1) * 3 + 1] ?? 0;
    const az = stroke[(i - 1) * 3 + 2] ?? 0;
    const bx = stroke[i * 3] ?? 0;
    const by = stroke[i * 3 + 1] ?? 0;
    const bz = stroke[i * 3 + 2] ?? 0;
    const length = Math.hypot(bx - ax, by - ay);
    const segmentStart = travelled;
    const segmentEnd = travelled + length;
    travelled = segmentEnd;
    if (segmentEnd < startLength || segmentStart > endLength) continue;
    const at = (distance: number) => {
      const t = length > 0 ? clamp((distance - segmentStart) / length) : 0;
      points.push(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t);
    };
    if (points.length === 0) at(Math.max(startLength, segmentStart));
    if (segmentEnd <= endLength) points.push(bx, by, bz);
    else {
      at(endLength);
      break;
    }
  }
  return points;
}

/** Arrondi à deux décimales, sans zéros inutiles : des chemins SVG courts. */
function fmt(value: number): string {
  return String(Math.round(value * 100) / 100);
}

/** Courbe lisse (Catmull-Rom convertie en Bézier cubiques) passant par les points. */
function smoothPath(xs: number[], ys: number[]): string {
  const n = xs.length;
  if (n < 2) return '';
  let d = `M${fmt(xs[0] ?? 0)} ${fmt(ys[0] ?? 0)}`;
  if (n === 2) return `${d}L${fmt(xs[1] ?? 0)} ${fmt(ys[1] ?? 0)}`;
  for (let i = 0; i < n - 1; i += 1) {
    const x0 = xs[Math.max(0, i - 1)] ?? 0;
    const y0 = ys[Math.max(0, i - 1)] ?? 0;
    const x1 = xs[i] ?? 0;
    const y1 = ys[i] ?? 0;
    const x2 = xs[i + 1] ?? 0;
    const y2 = ys[i + 1] ?? 0;
    const x3 = xs[Math.min(n - 1, i + 2)] ?? 0;
    const y3 = ys[Math.min(n - 1, i + 2)] ?? 0;
    d += `C${fmt(x1 + (x2 - x0) / 6)} ${fmt(y1 + (y2 - y0) / 6)} ${fmt(x2 - (x3 - x1) / 6)} ${fmt(y2 - (y3 - y1) / 6)} ${fmt(x2)} ${fmt(y2)}`;
  }
  return d;
}

export interface StrokePaths {
  /** Parties devant la forme. */
  front: string;
  /** Parties derrière la forme (anneau en orbite, par exemple). */
  back: string;
}

/**
 * Chemins SVG de la portion visible du trait, séparés selon la profondeur.
 * Au passage de z = 0, le point de croisement termine un morceau et commence
 * le suivant, pour que les deux se raccordent sans trou.
 */
export function strokePaths(
  stroke: Stroke,
  reveal: readonly [number, number] = [0, 1],
): StrokePaths {
  const points = trimStroke(stroke, reveal[0], reveal[1]);
  const front: string[] = [];
  const back: string[] = [];
  let xs: number[] = [];
  let ys: number[] = [];
  let inFront = true;
  const flush = () => {
    const d = smoothPath(xs, ys);
    if (d) (inFront ? front : back).push(d);
  };
  for (let i = 0; i < points.length; i += 3) {
    const x = points[i] ?? 0;
    const y = points[i + 1] ?? 0;
    const z = points[i + 2] ?? 0;
    const pointInFront = z >= 0;
    if (i === 0) inFront = pointInFront;
    else if (pointInFront !== inFront) {
      const px = points[i - 3] ?? 0;
      const py = points[i - 2] ?? 0;
      const pz = points[i - 1] ?? 0;
      const t = pz === z ? 0 : pz / (pz - z);
      const cx = px + (x - px) * t;
      const cy = py + (y - py) * t;
      xs.push(cx);
      ys.push(cy);
      flush();
      xs = [cx];
      ys = [cy];
      inFront = pointInFront;
    }
    xs.push(x);
    ys.push(y);
  }
  flush();
  return { front: front.join(''), back: back.join('') };
}
