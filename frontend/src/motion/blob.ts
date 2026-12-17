/**
 * La forme pleine de l'orbe : un rond organique, légèrement irrégulier, qui
 * respire. Elle est toujours décrite par deux ronds : confondus, ils n'en font
 * qu'un ; écartés, la forme se dédouble. Un pont « métaballe » calculé (et non
 * un filtre SVG) les relie tant qu'ils sont proches, pour qu'ils se séparent
 * et se recollent comme deux gouttes.
 */
import { clamp, lerp, smoothstep } from './math';

export interface BlobPose {
  x1: number;
  y1: number;
  r1: number;
  x2: number;
  y2: number;
  r2: number;
  /** Irrégularité du contour (0 : cercle parfait ; 0,05 : organique). */
  wobble: number;
  opacity: number;
}

/** Un seul rond, centré en (x, y). */
export function singleBlob(radius: number, x = 0, y = 0, wobble = 0.05, opacity = 1): BlobPose {
  return { x1: x, y1: y, r1: radius, x2: x, y2: y, r2: radius, wobble, opacity };
}

/**
 * Deux ronds de part et d'autre du centre. `split` va de 0 (un seul rond de
 * rayon `radius`) à 1 (deux ronds séparés, chacun plus petit), selon un axe
 * d'angle `axis` (radians).
 */
export function splitBlob(radius: number, split: number, axis: number, wobble = 0.05): BlobPose {
  const s = clamp(split);
  const r = radius * lerp(1, 0.64, s);
  const distance = radius * 0.98 * s;
  const dx = Math.cos(axis) * distance;
  const dy = Math.sin(axis) * distance;
  return { x1: -dx, y1: -dy, r1: r, x2: dx, y2: dy, r2: r * lerp(1, 0.9, s), wobble, opacity: 1 };
}

export function lerpBlob(from: BlobPose, to: BlobPose, t: number): BlobPose {
  return {
    x1: lerp(from.x1, to.x1, t),
    y1: lerp(from.y1, to.y1, t),
    r1: lerp(from.r1, to.r1, t),
    x2: lerp(from.x2, to.x2, t),
    y2: lerp(from.y2, to.y2, t),
    r2: lerp(from.r2, to.r2, t),
    wobble: lerp(from.wobble, to.wobble, t),
    opacity: lerp(from.opacity, to.opacity, t),
  };
}

function fmt(value: number): string {
  return String(Math.round(value * 100) / 100);
}

/**
 * Rayon d'un contour organique dans la direction `angle` : quelques
 * harmoniques lentes, déphasées par `seed`, qui dérivent avec le temps.
 */
export function organicRadius(
  radius: number,
  angle: number,
  wobble: number,
  t: number,
  seed = 0,
): number {
  const n =
    0.55 * Math.sin(2 * angle + 0.9 * t + seed) +
    0.3 * Math.sin(3 * angle - 0.7 * t + 2.1 * seed + 1.3) +
    0.15 * Math.sin(5 * angle + 0.5 * t + 3.7 * seed + 0.4);
  return radius * (1 + wobble * n);
}

/** Contour fermé et lisse d'un rond organique, en chemin SVG. */
export function blobOutline(
  cx: number,
  cy: number,
  radius: number,
  wobble: number,
  t: number,
  seed = 0,
  points = 40,
): string {
  if (radius <= 0.01) return '';
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < points; i += 1) {
    const angle = (i / points) * Math.PI * 2;
    const r = organicRadius(radius, angle, wobble, t, seed);
    xs.push(cx + Math.cos(angle) * r);
    ys.push(cy + Math.sin(angle) * r);
  }
  // Catmull-Rom fermée, convertie en Bézier cubiques.
  let d = `M${fmt(xs[0] ?? 0)} ${fmt(ys[0] ?? 0)}`;
  for (let i = 0; i < points; i += 1) {
    const at = (k: number) => (k + points) % points;
    const x0 = xs[at(i - 1)] ?? 0;
    const y0 = ys[at(i - 1)] ?? 0;
    const x1 = xs[i] ?? 0;
    const y1 = ys[i] ?? 0;
    const x2 = xs[at(i + 1)] ?? 0;
    const y2 = ys[at(i + 1)] ?? 0;
    const x3 = xs[at(i + 2)] ?? 0;
    const y3 = ys[at(i + 2)] ?? 0;
    d += `C${fmt(x1 + (x2 - x0) / 6)} ${fmt(y1 + (y2 - y0) / 6)} ${fmt(x2 - (x3 - x1) / 6)} ${fmt(y2 - (y3 - y1) / 6)} ${fmt(x2)} ${fmt(y2)}`;
  }
  return `${d}Z`;
}

/**
 * Pont « métaballe » entre deux cercles (d'après l'exemple classique de
 * Hiroyuki Sato pour Paper.js) : deux courbes tangentes aux cercles, qui
 * s'amincissent quand les cercles s'éloignent puis disparaissent sans à-coup.
 * Renvoie une chaîne vide quand il n'y a rien à relier.
 */
export function metaballBridge(
  x1: number,
  y1: number,
  r1: number,
  x2: number,
  y2: number,
  r2: number,
  handleRate = 2.4,
): string {
  const d = Math.hypot(x2 - x1, y2 - y1);
  const maxDistance = (r1 + r2) * 1.5;
  if (r1 <= 0 || r2 <= 0 || d <= Math.abs(r1 - r2) + 0.5 || d >= maxDistance) return '';
  // L'étalement du pont décroît jusqu'à zéro avant la distance maximale.
  const spread = 0.5 * (1 - smoothstep(r1 + r2, maxDistance, d));
  if (spread < 0.01) return '';

  let u1 = 0;
  let u2 = 0;
  if (d < r1 + r2) {
    u1 = Math.acos(clamp((r1 * r1 + d * d - r2 * r2) / (2 * r1 * d), -1, 1));
    u2 = Math.acos(clamp((r2 * r2 + d * d - r1 * r1) / (2 * r2 * d), -1, 1));
  }
  const angle1 = Math.atan2(y2 - y1, x2 - x1);
  const angle2 = Math.acos(clamp((r1 - r2) / d, -1, 1));
  const angle1a = angle1 + u1 + (angle2 - u1) * spread;
  const angle1b = angle1 - u1 - (angle2 - u1) * spread;
  const angle2a = angle1 + Math.PI - u2 - (Math.PI - u2 - angle2) * spread;
  const angle2b = angle1 - Math.PI + u2 + (Math.PI - u2 - angle2) * spread;
  const on = (x: number, y: number, angle: number, r: number) =>
    [x + Math.cos(angle) * r, y + Math.sin(angle) * r] as const;
  const p1a = on(x1, y1, angle1a, r1);
  const p1b = on(x1, y1, angle1b, r1);
  const p2a = on(x2, y2, angle2a, r2);
  const p2b = on(x2, y2, angle2b, r2);

  const totalRadius = r1 + r2;
  let handle = Math.min(
    spread * handleRate,
    Math.hypot(p1a[0] - p2a[0], p1a[1] - p2a[1]) / totalRadius,
  );
  handle *= Math.min(1, (d * 2) / totalRadius);
  const h1 = r1 * handle;
  const h2 = r2 * handle;
  const half = Math.PI / 2;
  const h1a = on(p1a[0], p1a[1], angle1a - half, h1);
  const h2a = on(p2a[0], p2a[1], angle2a + half, h2);
  const h2b = on(p2b[0], p2b[1], angle2b - half, h2);
  const h1b = on(p1b[0], p1b[1], angle1b + half, h1);

  return (
    `M${fmt(p1a[0])} ${fmt(p1a[1])}` +
    `C${fmt(h1a[0])} ${fmt(h1a[1])} ${fmt(h2a[0])} ${fmt(h2a[1])} ${fmt(p2a[0])} ${fmt(p2a[1])}` +
    `L${fmt(p2b[0])} ${fmt(p2b[1])}` +
    `C${fmt(h2b[0])} ${fmt(h2b[1])} ${fmt(h1b[0])} ${fmt(h1b[1])} ${fmt(p1b[0])} ${fmt(p1b[1])}Z`
  );
}
