/**
 * Le dessin de « Le Mot », le signe de Hublot l'assistant : une bulle fine comme
 * un cheveu, sa pointe en bas à gauche, et trois lignes de texte dedans. Des
 * fonctions pures : une pose (des nombres) entre, des chemins SVG sortent.
 *
 * Mêmes unités que L'Aube (viewBox de -70 à 70, cadre de rayon 62) : les deux
 * signes ont la même place et la même finesse, on ne les confond pas pour autant.
 */
import { clamp, lerp } from '../math';
import { FRAME_RADIUS } from '../orb/geometry';

const { PI, cos, hypot, max, min, sin } = Math;

/** Une ligne de la bulle. Aussi courte qu'épaisse, c'est un point. */
export interface RowPose {
  x: number;
  y: number;
  /** Demi-longueur. */
  half: number;
  /** Demi-épaisseur. */
  radius: number;
  /** De 0 (Large) à 1 (Ciré). */
  gold: number;
  opacity: number;
}

export interface SpeechMarkPose {
  /** Place de la lumière sur le contour, en tours, depuis la pointe. */
  light: number;
  /** Étendue de la lumière, en tours, de part et d'autre. */
  spread: number;
  /** De 0 à 1 : portion dessinée du contour. */
  traced: number;
  /** De 0 à 1 : la lumière fait tout le tour (réponse complète). */
  closed: number;
  /** De 0 à 1 : la coche se dessine. */
  check: number;
  /** De 0 à 1 : la dernière ligne vire au rouge Bâbord. */
  warn: number;
  rows: readonly [RowPose, RowPose, RowPose];
}

export interface SpeechMarkDrawing {
  frame: string;
  lit: { d: string; opacity: number };
  rows: { d: string; line: number; gold: number; warn: number }[];
  check: string;
}

type Point = readonly [number, number];
type Hair = (width: number) => number;

const n = (value: number) => String(Math.round(value * 100) / 100);

function polygon(points: readonly Point[]): string {
  return points.length < 3 ? '' : `M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}Z`;
}

/** Rayon de la pointe de la bulle : ronde, comme la queue du logo. */
const TIP_RADIUS = 17;

/**
 * Le contour, de 0 à 1, en partant du milieu de la pointe et dans le sens
 * horaire : un cercle dont le quart en bas à gauche devient un coin arrondi.
 */
export function bubbleAt(turn: number): Point {
  const straight = FRAME_RADIUS - TIP_RADIUS;
  const tip = (PI / 2) * TIP_RADIUS;
  const around = PI * 1.5 * FRAME_RADIUS;
  const total = 2 * straight + tip + around;
  const center = FRAME_RADIUS - TIP_RADIUS;
  let left = (((turn % 1) + 1) % 1) * total;
  if (left < tip / 2) {
    const angle = (3 * PI) / 4 + left / TIP_RADIUS;
    return [-center + cos(angle) * TIP_RADIUS, center + sin(angle) * TIP_RADIUS];
  }
  left -= tip / 2;
  if (left < straight) return [-FRAME_RADIUS, center - left];
  left -= straight;
  if (left < around) {
    const angle = PI + left / FRAME_RADIUS;
    return [cos(angle) * FRAME_RADIUS, sin(angle) * FRAME_RADIUS];
  }
  left -= around;
  if (left < straight) return [-left, FRAME_RADIUS];
  left -= straight;
  const angle = PI / 2 + left / TIP_RADIUS;
  return [-center + cos(angle) * TIP_RADIUS, center + sin(angle) * TIP_RADIUS];
}

/** Un trait d'épaisseur variable le long du contour, de `from` à `to`. */
function ribbon(from: number, to: number, half: (u: number) => number, steps: number): string {
  if (to - from < 0.002) return '';
  const outer: Point[] = [];
  const inner: Point[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const u = i / steps;
    const turn = lerp(from, to, u);
    const [x, y] = bubbleAt(turn);
    const [x1, y1] = bubbleAt(turn - 0.002);
    const [x2, y2] = bubbleAt(turn + 0.002);
    const length = hypot(x2 - x1, y2 - y1) || 1;
    const dx = ((y2 - y1) / length) * half(u);
    const dy = (-(x2 - x1) / length) * half(u);
    outer.push([x + dx, y + dy]);
    inner.push([x - dx, y - dy]);
  }
  return polygon([...outer, ...inner.reverse()]);
}

/** Un trait droit aux bouts ronds. */
function capsule({ x, y, half }: RowPose, radius: number): string {
  if (half < 0.4) return '';
  const h = max(half, radius) - radius;
  const r = n(radius);
  return (
    `M${n(x - h)} ${n(y - radius)}H${n(x + h)}A${r} ${r} 0 0 1 ${n(x + h)} ${n(y + radius)}` +
    `H${n(x - h)}A${r} ${r} 0 0 1 ${n(x - h)} ${n(y - radius)}Z`
  );
}

/** La coche de L'Aube : une seule réussite dans tout Hublot. */
const CHECK_STEPS = 28;
const CHECK: readonly Point[] = (() => {
  const corners: readonly Point[] = [
    [-24, 5],
    [-9, 20],
    [-6.4, 21.6],
    [-3.6, 20],
    [26, -15],
  ];
  const segments = corners.slice(1).map((to, i) => {
    const from = corners[i] as Point;
    return { from, to, length: hypot(to[0] - from[0], to[1] - from[1]) };
  });
  const total = segments.reduce((sum, { length }) => sum + length, 0);
  return Array.from({ length: CHECK_STEPS + 1 }, (_, step): Point => {
    let left = (step / CHECK_STEPS) * total;
    for (const { from, to, length } of segments) {
      if (left <= length) {
        return [lerp(from[0], to[0], left / length), lerp(from[1], to[1], left / length)];
      }
      left -= length;
    }
    return corners[corners.length - 1] as Point;
  });
})();

function checkPath(progress: number, hair: Hair): string {
  const last = Math.round(CHECK_STEPS * clamp(progress));
  const outer: Point[] = [];
  const inner: Point[] = [];
  for (let i = 0; i <= last; i += 1) {
    const [x, y] = CHECK[i] as Point;
    const [x1, y1] = CHECK[max(0, i - 1)] as Point;
    const [x2, y2] = CHECK[min(last, i + 1)] as Point;
    const length = hypot(x2 - x1, y2 - y1) || 1;
    const half = hair(2.4) * (0.32 + 0.4 * sin(PI * clamp((i / CHECK_STEPS) * 1.35)));
    const dx = ((y1 - y2) / length) * half;
    const dy = ((x2 - x1) / length) * half;
    outer.push([x + dx, y + dy]);
    inner.push([x - dx, y - dy]);
  }
  return last < 1 ? '' : polygon([...outer, ...inner.reverse()]);
}

export function drawSpeechMark(pose: SpeechMarkPose, hair: Hair): SpeechMarkDrawing {
  const thin = hair(1.15) / 2;
  const traced = clamp(pose.traced);
  // Réponse complète : la lumière s'étend jusqu'à faire le tour.
  const spread = lerp(pose.spread, 0.52, pose.closed);
  const swelling = 0.9 + 0.5 * (1 - pose.closed);
  return {
    frame: ribbon(0, traced, () => thin, 96),
    lit: {
      d: ribbon(
        pose.light - spread,
        pose.light + spread,
        (u) => thin + swelling * sin(PI * u) ** 1.4,
        64,
      ),
      opacity: clamp(traced * 1.5) * (1 - pose.warn),
    },
    rows: pose.rows.map((row, i) => {
      // Une ligne de texte garde une épaisseur visible, même toute petite.
      const radius = row.radius < 3 ? max(row.radius, hair(2.6) / 2) : row.radius;
      const gold = clamp(row.gold);
      const warn = i === 2 ? clamp(pose.warn) : 0;
      return {
        d: capsule(row, radius),
        line: row.opacity * (1 - gold) * (1 - warn),
        gold: row.opacity * gold * (1 - warn),
        warn,
      };
    }),
    check: checkPath(pose.check, hair),
  };
}
