/**
 * Transforme une pose de L'Aube en dessin : des chemins SVG et quelques
 * nombres, prêts à être écrits en attributs. Aucune couleur ici : elles
 * viennent des variables CSS de l'orbe (voir `Orb.module.css`).
 */
import { clamp, lerp, smoothstep } from '../math';
import type { OrbPose } from './engine';
import { FRAME_RADIUS, type OrbDetail } from './geometry';
import { onFrame, waterLevel } from './poses';

/** Une ligne d'eau : ses deux bras, et le reflet entre les deux. */
export interface WaterDrawing {
  left: string;
  right: string;
  shine: string;
  opacity: number;
}

export interface OrbDrawing {
  /** Le cadre, un cheveu qui s'épaissit là où passe la lumière. */
  frame: string;
  /** Centre et portée de la lumière sur le cadre. */
  light: { x: number; y: number; reach: number; halo: number };
  /** Le soleil, coupé par l'horizon. */
  sun: { path: string; y: number; radius: number; haloY: number; halo: number; warn: number };
  water: WaterDrawing[];
  /** La coche, tracée d'un seul geste. */
  check: string;
}

const TAU = Math.PI * 2;
const { sin, cos, exp, sqrt, asin, abs, max, min, round } = Math;
const n = (value: number) => String(round(value * 100) / 100);

/** Un contour fermé qui passe par `points`. */
function outline(points: readonly (readonly [number, number])[]): string {
  return points.length < 3 ? '' : `M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}Z`;
}

const FRAME_STEPS = 76;

function framePath({ sky }: OrbPose, hair: OrbDetail['hair']): string {
  const edge = asin(clamp(sky.horizon / FRAME_RADIUS, -0.98, 0.98));
  const start = Math.PI - edge + 0.02;
  // Posé sur l'eau, le cadre s'arrête à l'horizon ; fermé, il fait le tour.
  const sweep = lerp(Math.PI + 2 * edge, TAU, sky.closed) * sky.traced;
  if (sweep < 0.02) return '';
  const outer: [number, number][] = [];
  const inner: [number, number][] = [];
  for (let i = 0; i <= FRAME_STEPS; i += 1) {
    const angle = start + (sweep * i) / FRAME_STEPS;
    const away = abs(Math.atan2(sin(angle - sky.light), cos(angle - sky.light)));
    const lit = exp(-((away / max(0.05, sky.spread)) ** 2) * 1.6);
    const tip = min(1, min(i, FRAME_STEPS - i) / (FRAME_STEPS * 0.15) + 0.25);
    const taper = lerp(tip, 1, smoothstep(0.4, 1, sky.closed));
    const half = (hair(1.15) * 0.5 + 0.8 * lit) * taper;
    outer.push([cos(angle) * (FRAME_RADIUS + half), sin(angle) * (FRAME_RADIUS + half)]);
    inner.push([cos(angle) * (FRAME_RADIUS - half), sin(angle) * (FRAME_RADIUS - half)]);
  }
  return outline([...outer, ...inner.reverse()]);
}

/** Un disque, coupé par l'horizon `cut`. */
export function sunPath(y: number, radius: number, cut: number): string {
  if (radius < 0.3 || y - radius >= cut) return '';
  const r = n(radius);
  if (y + radius <= cut) {
    return `M${n(-radius)} ${n(y)}A${r} ${r} 0 1 1 ${r} ${n(y)}A${r} ${r} 0 1 1 ${n(-radius)} ${n(y)}Z`;
  }
  const half = sqrt(radius * radius - (cut - y) ** 2);
  return `M${n(-half)} ${n(cut)}A${r} ${r} 0 ${y < cut ? 1 : 0} 1 ${n(half)} ${n(cut)}Z`;
}

const BLADE_STEPS = 6;

/** Le morceau d'une ligne effilée entre `from` et `to` (fractions de -1 à 1). */
function blade(x: number, y: number, half: number, height: number, from: number, to: number) {
  if (to - from < 0.01) return '';
  const top: [number, number][] = [];
  const bottom: [number, number][] = [];
  for (let i = 0; i <= BLADE_STEPS; i += 1) {
    const at = lerp(from, to, i / BLADE_STEPS);
    const thick = height * (1 - at * at) ** 0.8;
    top.push([x + at * half, y - thick]);
    bottom.push([x + at * half, y + thick]);
  }
  return outline([...top, ...bottom.reverse()]);
}

const NO_WATER: WaterDrawing = { left: '', right: '', shine: '', opacity: 0 };

function waterDrawing(pose: OrbPose, index: number, hair: OrbDetail['hair']): WaterDrawing {
  const line = pose.water[index];
  if (!line || line.half < 0.6 || line.opacity < 0.01) return NO_WATER;
  const count = pose.water.length;
  const y = waterLevel(pose.sky.horizon, index, count);
  const height = hair(1.5 - (0.4 * index) / count) * 0.5;
  const { x, half, opacity } = line;
  const shine = clamp(line.shine);
  // Le reflet et les bras se recouvrent un peu : l'un s'efface dans l'autre.
  const edge = shine < 0.02 ? 0 : min(0.09, 4.5 / half);
  // Sans reflet, les deux bras se croisent : la ligne reste entière au milieu.
  const cross = 0.2 * (1 - smoothstep(0, 0.07, shine));
  const arm = clamp(shine - edge * 0.4, 0, 0.98) - cross;
  return {
    left: blade(x, y, half, height, -1, -arm),
    right: blade(x, y, half, height, arm, 1),
    shine:
      shine < 0.02 ? '' : blade(x, y, half, height, -min(1, shine + edge), min(1, shine + edge)),
    opacity: round(opacity * 1000) / 1000,
  };
}

/** Le geste de la coche, fin au départ, plein au creux. */
const CHECK = (() => {
  const corners: [number, number][] = [
    [-24, 2],
    [-9, 17],
    [-6.4, 18.6],
    [-3.6, 17],
    [26, -18],
  ];
  const points: [number, number][] = [];
  const lengths = corners.slice(1).map((to, i) => {
    const from = corners[i] ?? to;
    return Math.hypot(to[0] - from[0], to[1] - from[1]);
  });
  const total = lengths.reduce((sum, length) => sum + length, 0);
  for (let i = 0; i <= 28; i += 1) {
    let left = (i / 28) * total;
    let segment = 0;
    while (segment < lengths.length - 1 && left > (lengths[segment] ?? 0)) {
      left -= lengths[segment] ?? 0;
      segment += 1;
    }
    const from = corners[segment] ?? [0, 0];
    const to = corners[segment + 1] ?? from;
    const at = left / (lengths[segment] || 1);
    points.push([lerp(from[0], to[0], at), lerp(from[1], to[1], at)]);
  }
  return points;
})();
const CHECK_DROP = 8;

function checkPath(progress: number, hair: OrbDetail['hair']): string {
  const last = round((CHECK.length - 1) * clamp(progress));
  if (last < 1) return '';
  const top: [number, number][] = [];
  const bottom: [number, number][] = [];
  for (let i = 0; i <= last; i += 1) {
    const [x, y] = CHECK[i] ?? [0, 0];
    const [ax, ay] = CHECK[max(0, i - 1)] ?? [x, y];
    const [bx, by] = CHECK[min(last, i + 1)] ?? [x, y];
    const length = Math.hypot(bx - ax, by - ay) || 1;
    const half = hair(2.4) * (0.32 + 0.4 * sin(Math.PI * clamp((i / (CHECK.length - 1)) * 1.35)));
    const [dx, dy] = [((ay - by) / length) * half, ((bx - ax) / length) * half];
    top.push([x + dx, y + dy + CHECK_DROP]);
    bottom.push([x - dx, y - dy + CHECK_DROP]);
  }
  return outline([...top, ...bottom.reverse()]);
}

export function drawPose(pose: OrbPose, detail: OrbDetail): OrbDrawing {
  const { sky } = pose;
  const open = 1 - sky.closed;
  const [lightX, lightY] = onFrame(sky.light);
  // Une fois le cadre fermé, l'eau s'est retirée : plus rien ne coupe le soleil.
  const cut = lerp(sky.horizon - 1.2, 200, smoothstep(0.2, 0.6, sky.closed));
  const sunY = sky.horizon * open + sky.sunY;
  const above = smoothstep(-6, 8, sky.horizon - lightY);
  return {
    frame: framePath(pose, detail.hair),
    light: {
      x: lightX,
      y: lightY,
      reach: FRAME_RADIUS * 1.4 * max(0.05, sky.spread),
      halo: clamp(0.7 * min(1, sky.spread) * above * sky.traced * open),
    },
    sun: {
      path: sunPath(sunY, sky.sunRadius, cut),
      y: sunY,
      radius: sky.sunRadius,
      haloY: min(sunY, cut),
      halo: sunY - sky.sunRadius >= cut ? 0 : sky.glow / 2,
      warn: clamp(sky.warn),
    },
    water: pose.water.map((_, index) => waterDrawing(pose, index, detail.hair)),
    check: checkPath(sky.check, detail.hair),
  };
}
