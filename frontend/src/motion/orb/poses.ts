/**
 * La pose de L'Aube dans chaque état : fonctions pures du temps, du niveau
 * sonore et du tempérament. Deux idées rendent le mouvement souple :
 * - la voix voyage : une ligne d'eau entend le niveau un peu après celle du
 *   dessus (`level(delay)`), si bien que la voix descend le reflet ;
 * - l'eau n'est jamais tout à fait plate : une houle lente (`swell`).
 */
import { bump, clamp, easeOutCubic, lerp } from '../math';
import { FRAME_RADIUS } from './geometry';
import type { OrbFrame, OrbPhase, SkyPose, WaterPose } from './types';

const TAU = Math.PI * 2;
const TOP = -Math.PI / 2;
/** Vitesse de la lumière qui fait le tour du cadre, en radians par seconde. */
const LAP_SPEED = 1.9;
/** Durée du soleil passé sous l'horizon, avant une question. */
const DIP = 0.7;

const { sin, cos, exp, sqrt, asin } = Math;
const settle = (t: number) => {
  const x = clamp(t);
  return x * x * x * (x * (x * 6 - 15) + 10);
};

/** Une houle calme : trois sinus dont les périodes ne tombent jamais ensemble. */
export function swell(t: number, seed: number): number {
  return (
    0.55 * sin(t * 0.83 + seed * 1.7) +
    0.3 * sin(t * 1.31 - seed * 2.3 + 1) +
    0.15 * sin(t * 2.17 + seed * 3.1)
  );
}

/** Un battement par 1,33 s : le signal d'une réponse prête. */
const beat = (t: number, delay = 0) => bump((((t * 0.75 - delay) % 1) + 1) % 1);

/** La lumière qui tourne pendant la réflexion. */
function lapLight({ elapsed, variant }: OrbFrame): number {
  return variant.light + elapsed * LAP_SPEED * variant.tempo;
}

const CALM: Omit<SkyPose, 'sunY' | 'light'> = {
  horizon: 14,
  sunRadius: 12,
  spread: 0.75,
  glow: 1,
  warn: 0,
  closed: 0,
  check: 0,
  traced: 1,
};

function idleSky({ t, variant }: OrbFrame): SkyPose {
  return {
    ...CALM,
    sunY: variant.sun + 0.8 * sin(t),
    light: variant.light + 0.12 * swell(t * 0.8, 1),
  };
}

/** Le cadre, la lumière et le soleil d'un état. */
export function skyPose(phase: OrbPhase, frame: OrbFrame): SkyPose {
  const { t, elapsed, level, variant } = frame;
  const { sun, light } = variant;
  const voice = level(0);
  switch (phase) {
    case 'idle':
      return idleSky(frame);
    case 'speaking':
      if (variant.dips && elapsed < DIP) {
        return { ...CALM, sunY: 20, light: light + 5 * elapsed, spread: 0.4, glow: 0.2 };
      }
      return {
        ...CALM,
        horizon: 14 - 3 * voice,
        sunY: sun - 6 * voice,
        sunRadius: 12 + 2.5 * voice,
        light,
        spread: 0.8 + 0.5 * voice,
        glow: 1 + voice,
      };
    case 'listening':
      // L'horizon monte avec le micro ; la lumière passe tout en haut.
      return {
        ...CALM,
        horizon: 30 - 36 * voice,
        sunY: -3,
        sunRadius: 12 + 2 * voice,
        light: TOP,
        spread: 0.5 + 1.1 * voice,
        glow: 1 + voice,
      };
    case 'thinking':
      return { ...CALM, sunY: 5, light: lapLight(frame), spread: 0.95, glow: 0.8 };
    case 'done':
      return {
        ...CALM,
        horizon: 40,
        sunY: -44,
        sunRadius: 11 + 3 * bump((elapsed - 0.2) / 0.6),
        light: TOP,
        spread: 8,
        glow: 1.5,
        closed: 1,
        check: easeOutCubic(clamp((elapsed - 0.3) / 0.6)),
      };
    case 'error':
      // Un « non » discret, une seule fois, puis la lumière s'éteint.
      return {
        ...CALM,
        horizon: 24 + 2 * sin(elapsed * 10) * exp(-elapsed * 2.8),
        sunY: 2,
        light: Math.PI / 2,
        spread: 0.2,
        glow: 0.5,
        warn: 1,
      };
    case 'hello': {
      // La lumière mène le trait : elle dessine le cadre de gauche à droite.
      const rise = settle(elapsed / 1.6);
      const horizon = lerp(60, CALM.horizon, rise);
      const edge = asin(horizon / FRAME_RADIUS);
      const traced = easeOutCubic(clamp(elapsed / 1.4));
      const tip = (Math.PI + 2 * edge) * traced - Math.PI - edge;
      const calm = idleSky(frame);
      return {
        ...calm,
        horizon,
        sunY: lerp(24, calm.sunY, easeOutCubic(clamp((elapsed - 0.5) / 1.1))),
        light: lerp(tip, calm.light, settle(elapsed - 1)),
        glow: 1 + bump((elapsed - 1.2) / 0.9),
        traced,
      };
    }
    case 'folded':
      return { ...CALM, horizon: 20, sunY: 6, light, spread: 0.5, glow: 0.7 };
    case 'awake':
      return {
        ...CALM,
        horizon: 11,
        sunY: -9,
        sunRadius: 13,
        light: light + 0.35 * sin(t * 2),
        spread: 1.1,
        glow: 1.5,
      };
    case 'ready': {
      const pulse = beat(t);
      return {
        ...CALM,
        horizon: 13,
        sunY: -7 - 3 * pulse,
        sunRadius: 13 + pulse,
        light,
        spread: 1 + 1.4 * pulse,
        glow: 1.8,
      };
    }
  }
}

/** Hauteur de la ligne `index`, sur `count`, sous un horizon donné. */
export function waterLevel(horizon: number, index: number, count: number): number {
  const depth = index / count;
  return horizon + (FRAME_RADIUS - horizon) * 0.94 * (0.8 * depth + 0.2 * depth * depth) + 0.4;
}

/** Demi-largeur du cadre à la hauteur `y`. */
function chordAt(y: number): number {
  return sqrt(Math.max(0, FRAME_RADIUS * FRAME_RADIUS - y * y));
}

/** La ligne d'eau `index` (0 : l'horizon, qui tient au cadre) d'un état. */
export function waterPose(
  phase: OrbPhase,
  frame: OrbFrame,
  index: number,
  count: number,
  horizon: number,
): WaterPose {
  const { t, elapsed, level, variant } = frame;
  const depth = index / count;
  const y = waterLevel(horizon, index, count);
  const chord = chordAt(y);
  const taper = chord * (1 - 0.42 * depth);
  const voice = level(0.04 + depth * 0.35);
  /** L'horizon garde la largeur du cadre ; les autres lignes suivent l'état. */
  const line = (half: number) => (index === 0 ? chord - 1.5 : half);
  const calm: WaterPose = {
    x: 3.4 * variant.sway * depth * swell(t, index),
    half: line(taper * (0.9 + 0.05 * swell(t * 1.2, index + 2))),
    shine: 0.24 * (1 - depth) + 0.08,
    opacity: 1 - 0.3 * depth,
  };

  switch (phase) {
    case 'speaking':
      if (variant.dips && elapsed < DIP) {
        return { x: 0, half: line(3), shine: 0, opacity: 0.5 - 0.4 * depth };
      }
      return {
        x: 2.4 * voice * sin(t * 6 - index),
        half: line(taper * (0.4 + 0.75 * voice * (0.7 + 0.3 * sin(t * 9 - index)))),
        shine: 0.2 + 0.35 * voice,
        opacity: 1 - 0.25 * depth,
      };
    case 'listening':
      return {
        x: 0,
        half: line(taper * 0.82),
        shine: 0.15 + 0.5 * voice,
        opacity: 0.9 - 0.4 * depth,
      };
    case 'thinking': {
      // Sous l'horizon, la lumière qui passe éclaire l'eau à sa hauteur.
      const light = lapLight(frame);
      const near = (sin(light) * FRAME_RADIUS - y) / 13;
      const lit = Math.max(0, sin(light)) * exp(-near * near);
      return {
        x: 6 * depth * sin(elapsed * LAP_SPEED * variant.tempo - depth),
        half: line(taper * 0.72),
        shine: 0.1 + 0.6 * lit,
        opacity: 0.8 - 0.3 * depth + 0.2 * lit,
      };
    }
    case 'done':
      return { x: 0, half: 0, shine: 0, opacity: 0 };
    case 'error':
      return {
        x: (index % 2 ? 6 : -6) * depth,
        half: line(taper * 0.45),
        shine: 0,
        opacity: 0.6 - 0.2 * depth,
      };
    case 'hello':
      return {
        ...calm,
        half: calm.half * easeOutCubic(clamp((elapsed - 0.2 - depth * 0.5) / 0.9)),
      };
    case 'ready': {
      const pulse = beat(t, 0.2 + depth * 0.4);
      return {
        x: 0,
        half: line(taper * (0.85 + 0.1 * pulse)),
        shine: 0.2 + 0.6 * pulse,
        opacity: 1,
      };
    }
    case 'idle':
    case 'folded':
    case 'awake':
      return calm;
  }
}

/** L'écart le plus court entre deux angles, dans ]-π, π]. */
export function angleGap(from: number, to: number): number {
  const gap = (to - from) % TAU;
  if (gap > Math.PI) return gap - TAU;
  return gap <= -Math.PI ? gap + TAU : gap;
}

/** Place d'un angle sur le cadre. */
export function onFrame(angle: number): readonly [number, number] {
  return [cos(angle) * FRAME_RADIUS, sin(angle) * FRAME_RADIUS];
}
