/**
 * Le crayon de la page d'accueil : une ligne est une suite de courbes de Bézier
 * bout à bout. Fonctions pures, sans DOM.
 */

/** Une courbe : départ, deux points de contrôle, arrivée (x et y alternés). */
export type Curve = readonly [
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x3: number,
  y3: number,
];

export type Point = readonly [x: number, y: number];

const RADIANS = Math.PI / 180;

/** Trace une ligne sans jamais lever le crayon. */
export class Pen {
  readonly curves: Curve[] = [];
  x: number;
  y: number;

  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
  }

  curveTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): this {
    this.curves.push([this.x, this.y, x1, y1, x2, y2, x, y]);
    this.x = x;
    this.y = y;
    return this;
  }

  lineTo(x: number, y: number): this {
    const [dx, dy] = [(x - this.x) / 3, (y - this.y) / 3];
    return this.curveTo(this.x + dx, this.y + dy, x - dx, y - dy, x, y);
  }

  /** Arc de cercle entre deux angles, en degrés (0 : à droite, sens horaire à l'écran). */
  arc(cx: number, cy: number, radius: number, from: number, to: number): this {
    const parts = Math.max(1, Math.ceil(Math.abs(to - from) / 60));
    const step = ((to - from) / parts) * RADIANS;
    const pull = (4 / 3) * Math.tan(step / 4) * radius;
    for (let i = 0; i < parts; i += 1) {
      const [a, b] = [from * RADIANS + i * step, from * RADIANS + (i + 1) * step];
      const [ax, ay] = [cx + radius * Math.cos(a), cy + radius * Math.sin(a)];
      const [bx, by] = [cx + radius * Math.cos(b), cy + radius * Math.sin(b)];
      if (Math.hypot(ax - this.x, ay - this.y) > 0.5) this.lineTo(ax, ay);
      this.curveTo(
        ax - pull * Math.sin(a),
        ay + pull * Math.cos(a),
        bx + pull * Math.sin(b),
        by - pull * Math.cos(b),
        bx,
        by,
      );
    }
    return this;
  }

  /** Ligne brisée dont chaque angle est adouci sur `radius`. */
  through(points: readonly Point[], radius: number): this {
    const path: Point[] = [[this.x, this.y], ...points];
    for (let i = 1; i < path.length; i += 1) {
      const [before, corner, after] = [path[i - 1]!, path[i]!, path[i + 1]];
      if (!after) {
        this.lineTo(corner[0], corner[1]);
        break;
      }
      const [cx, cy] = corner;
      const [inX, inY] = [before[0] - cx, before[1] - cy];
      const [outX, outY] = [after[0] - cx, after[1] - cy];
      const [inLength, outLength] = [Math.hypot(inX, inY) || 1, Math.hypot(outX, outY) || 1];
      const soft = Math.min(radius, inLength / 2, outLength / 2);
      const [ix, iy] = [(inX / inLength) * soft, (inY / inLength) * soft];
      const [ox, oy] = [(outX / outLength) * soft, (outY / outLength) * soft];
      this.lineTo(cx + ix, cy + iy).curveTo(
        cx + ix * 0.4,
        cy + iy * 0.4,
        cx + ox * 0.4,
        cy + oy * 0.4,
        cx + ox,
        cy + oy,
      );
    }
    return this;
  }
}

/** La même ligne, parcourue dans l'autre sens. */
export function reversed(curves: readonly Curve[]): Curve[] {
  return curves
    .map(([x0, y0, x1, y1, x2, y2, x3, y3]): Curve => [x3, y3, x2, y2, x1, y1, x0, y0])
    .reverse();
}

/** La même ligne, agrandie puis posée à sa place dans la page. */
export function placed(curves: readonly Curve[], x: number, y: number, scale: number): Curve[] {
  return curves.map(([x0, y0, x1, y1, x2, y2, x3, y3]): Curve => [
    x + x0 * scale,
    y + y0 * scale,
    x + x1 * scale,
    y + y1 * scale,
    x + x2 * scale,
    y + y2 * scale,
    x + x3 * scale,
    y + y3 * scale,
  ]);
}

/** Le point de la courbe à `t` (0 au départ, 1 à l'arrivée). */
export function pointAt(curve: Curve, t: number): Point {
  const [x0, y0, x1, y1, x2, y2, x3, y3] = curve;
  const u = 1 - t;
  const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return [a * x0 + b * x1 + c * x2 + d * x3, a * y0 + b * y1 + c * y2 + d * y3];
}

const short = (value: number) => String(Math.round(value * 10) / 10);

/** L'attribut `d` d'un `<path>`. */
export function toPath(curves: readonly Curve[]): string {
  const first = curves[0];
  if (!first) return '';
  const moves = curves.map((curve) => `C${curve.slice(2).map(short).join(' ')}`);
  return `M${short(first[0])} ${short(first[1])}${moves.join('')}`;
}
