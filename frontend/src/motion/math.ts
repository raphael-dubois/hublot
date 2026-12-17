/**
 * Outils numériques du mouvement : bornes, interpolation et courbes
 * d'accélération. Fonctions pures, sans DOM.
 */

/** Ramène `value` entre `min` et `max` (0 et 1 par défaut). NaN donne `min`. */
export function clamp(value: number, min = 0, max = 1): number {
  if (Number.isNaN(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

/** Passage progressif de 0 à 1 entre `edge0` et `edge1` (dérivée nulle aux bords). */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Progression bornée de `elapsed` sur une fenêtre `[start, start + duration]`. */
export function progress(elapsed: number, start: number, duration: number): number {
  return clamp((elapsed - start) / duration);
}

export type Easing = (t: number) => number;

export const easeInOutCubic: Easing = (t) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

export const easeOutCubic: Easing = (t) => 1 - Math.pow(1 - t, 3);

export const easeInCubic: Easing = (t) => t * t * t;

/**
 * Courbe de Bézier cubique d'accélération, comme `cubic-bezier()` en CSS.
 * On inverse x(s) par Newton, puis par dichotomie si Newton ne converge pas.
 */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): Easing {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (s: number) => ((ax * s + bx) * s + cx) * s;
  const sampleY = (s: number) => ((ay * s + by) * s + cy) * s;
  const slopeX = (s: number) => (3 * ax * s + 2 * bx) * s + cx;

  return (t) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    let s = t;
    for (let i = 0; i < 8; i += 1) {
      const error = sampleX(s) - t;
      if (Math.abs(error) < 1e-6) return sampleY(s);
      const slope = slopeX(s);
      if (Math.abs(slope) < 1e-6) break;
      s -= error / slope;
    }
    let low = 0;
    let high = 1;
    s = t;
    for (let i = 0; i < 30; i += 1) {
      const x = sampleX(s);
      if (Math.abs(x - t) < 1e-6) break;
      if (x < t) low = s;
      else high = s;
      s = (low + high) / 2;
    }
    return sampleY(s);
  };
}

/** La courbe « marée » de DESIGN.md (`--ease-tide`). */
export const easeTide = cubicBezier(0.2, 0.7, 0.2, 1);

/** Petite bosse de 0 à 1 puis retour à 0 sur `[0, 1]` (sinus carré). */
export function bump(t: number): number {
  if (t <= 0 || t >= 1) return 0;
  const s = Math.sin(Math.PI * t);
  return s * s;
}

/** Générateur pseudo-aléatoire déterministe (mulberry32), pour des tests stables. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let r = Math.imul(state ^ (state >>> 15), 1 | state);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
