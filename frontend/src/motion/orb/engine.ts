/**
 * Le moteur de l'orbe : il sait dans quel état elle est, depuis quand, et
 * comment passer d'un état à l'autre. Aucune dépendance au DOM ni à React :
 * on lui donne le temps qui passe et le niveau sonore, il rend la pose de
 * l'image. C'est ce qui le rend testable.
 *
 * Un changement d'état ne coupe rien et n'arrive pas d'un bloc : les états
 * récents restent vivants et se fondent l'un dans l'autre, le ciel d'abord,
 * puis l'eau, ligne après ligne.
 */
import { clamp, lerp } from '../math';
import { angleGap, skyPose, waterPose } from './poses';
import type { OrbFrame, OrbPhase, OrbVariant, SkyPose, WaterPose } from './types';

/** Durée du fondu vers chaque état, en secondes. */
const ENTER: Record<OrbPhase, number> = {
  idle: 1,
  speaking: 0.7,
  listening: 0.95,
  thinking: 1.05,
  done: 0.75,
  error: 0.7,
  hello: 0,
  folded: 0.8,
  awake: 0.6,
  ready: 0.75,
};
/** Retard de la ligne d'eau la plus profonde sur le ciel, en secondes. */
const WATER_LAG = 0.25;
/** Un état installé depuis longtemps : ni entrée, ni fondu. */
const SETTLED = 60;
/** Au-delà, les états les plus anciens d'une suite très rapide sont oubliés. */
const MAX_STEPS = 6;

/** Le niveau garde une demi-seconde de mémoire, à pas fixe. */
const LEVEL_RATE = 60;
const LEVEL_MEMORY = 48;

/** Ce qui est dessiné à une image donnée. */
export interface OrbPose {
  sky: SkyPose;
  water: WaterPose[];
}

interface Step {
  phase: OrbPhase;
  at: number;
}

function blend(from: number, to: number, t: number): number {
  return lerp(from, to, t);
}

export function blendSky(from: SkyPose, to: SkyPose, t: number): SkyPose {
  return {
    horizon: blend(from.horizon, to.horizon, t),
    sunY: blend(from.sunY, to.sunY, t),
    sunRadius: blend(from.sunRadius, to.sunRadius, t),
    // La lumière prend le chemin le plus court, même après dix tours de cadre.
    light: from.light + angleGap(from.light, to.light) * t,
    spread: blend(from.spread, to.spread, t),
    glow: blend(from.glow, to.glow, t),
    warn: blend(from.warn, to.warn, t),
    closed: blend(from.closed, to.closed, t),
    check: blend(from.check, to.check, t),
    traced: blend(from.traced, to.traced, t),
  };
}

export function blendWater(from: WaterPose, to: WaterPose, t: number): WaterPose {
  return {
    x: blend(from.x, to.x, t),
    half: blend(from.half, to.half, t),
    shine: blend(from.shine, to.shine, t),
    opacity: blend(from.opacity, to.opacity, t),
  };
}

function easeInOut(t: number): number {
  const x = clamp(t);
  return x * x * x * (x * (x * 6 - 15) + 10);
}

export class OrbEngine {
  private variant: OrbVariant;
  private steps: Step[];
  private now = 0;
  private readonly levels = new Float32Array(LEVEL_MEMORY);
  private head = 0;
  private sinceLevel = 0;

  constructor(variant: OrbVariant, phase: OrbPhase) {
    this.variant = variant;
    this.steps =
      variant.hello && phase === 'idle' ? [{ phase: 'hello', at: 0 }] : [{ phase, at: -SETTLED }];
  }

  /** L'état en cours. */
  get phase(): OrbPhase {
    const last = this.steps[this.steps.length - 1];
    return last && last.phase !== 'hello' ? last.phase : 'idle';
  }

  get currentVariant(): OrbVariant {
    return this.variant;
  }

  /** Change d'état : le nouveau se fond dans ceux qui jouent encore. */
  setPhase(phase: OrbPhase): void {
    if (phase === this.phase) return;
    this.steps = [...this.steps.slice(1 - MAX_STEPS), { phase, at: this.now }];
  }

  /** Change de tempérament sans changer d'état (comparaisons du Studio). */
  setVariant(variant: OrbVariant): void {
    this.variant = variant;
  }

  /** Avance l'horloge de `dt` secondes, avec le niveau sonore lissé du moment. */
  advance(dt: number, level: number): void {
    this.now += dt;
    this.sinceLevel += dt * LEVEL_RATE;
    while (this.sinceLevel >= 1) {
      this.sinceLevel -= 1;
      this.head = (this.head + 1) % LEVEL_MEMORY;
      this.levels[this.head] = clamp(level);
    }
    // Un état entièrement installé remplace tous ceux qui le précèdent.
    const last = this.steps[this.steps.length - 1];
    if (this.steps.length > 1 && last && this.now - last.at > ENTER[last.phase] + WATER_LAG) {
      this.steps = [last];
    }
  }

  /** La pose de l'instant, avec `lines` lignes d'eau. */
  sample(lines: number): OrbPose {
    const frame: OrbFrame = {
      t: this.now,
      elapsed: 0,
      level: (delay) => this.levelAt(delay),
      variant: this.variant,
    };
    const sky = this.mix(
      0,
      (step) => skyPose(step.phase, frameAt(frame, this.now - step.at)),
      blendSky,
    );
    const water: WaterPose[] = [];
    for (let index = 0; index < lines; index += 1) {
      const lag = (index / lines) * WATER_LAG;
      water.push(
        this.mix(
          lag,
          (step) =>
            waterPose(
              step.phase,
              frameAt(frame, this.now - step.at - lag),
              index,
              lines,
              sky.horizon,
            ),
          blendWater,
        ),
      );
    }
    return { sky, water };
  }

  private levelAt(delay: number): number {
    const back = Math.min(LEVEL_MEMORY - 1, Math.max(0, Math.round(delay * LEVEL_RATE)));
    return this.levels[(this.head - back + LEVEL_MEMORY) % LEVEL_MEMORY] ?? 0;
  }

  /** Fond les états récents l'un dans l'autre, du plus ancien au plus neuf. */
  private mix<T>(
    lag: number,
    pose: (step: Step) => T,
    combine: (from: T, to: T, t: number) => T,
  ): T {
    const [first, ...rest] = this.steps as [Step, ...Step[]];
    let result = pose(first);
    for (const step of rest) {
      const weight = easeInOut((this.now - step.at - lag) / ENTER[step.phase]);
      if (weight >= 1) result = pose(step);
      else if (weight > 0) result = combine(result, pose(step), weight);
    }
    return result;
  }
}

function frameAt(frame: OrbFrame, elapsed: number): OrbFrame {
  return { ...frame, elapsed: Math.max(0, elapsed) };
}

/** Pose fixe pendant la réflexion : la lumière est en haut à gauche du cadre. */
const STILL_LIGHT = -2.4;
const STILL_LEVEL = 0.45;

/**
 * La pose fixe d'un état, affichée quand le mouvement est réduit : l'état est
 * installé, rien ne bouge, et chaque état reste reconnaissable.
 */
export function stillPose(variant: OrbVariant, phase: OrbPhase, lines: number): OrbPose {
  const frame: OrbFrame = {
    t: 0,
    elapsed: SETTLED,
    level: (delay) => STILL_LEVEL * (0.75 + 0.5 * Math.abs(Math.sin(delay * 17))),
    variant,
  };
  const sky = skyPose(phase, frame);
  if (phase === 'thinking') sky.light = STILL_LIGHT;
  const water = Array.from({ length: lines }, (_, index) =>
    waterPose(phase, frame, index, lines, sky.horizon),
  );
  return { sky, water };
}
