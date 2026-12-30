/**
 * Le mouvement de « Le Mot » : ce que font la bulle, ses lignes et sa lumière
 * dans chaque état de l'échange, et le passage de l'un à l'autre. Même
 * vocabulaire que L'Aube (`OrbPhase`), sans dépendre du DOM ni de React.
 *
 * Un changement d'état ne coupe rien : les états récents restent vivants et se
 * fondent l'un dans l'autre. Les trois lignes deviennent ainsi trois points
 * quand Hublot AI réfléchit, puis se rallongent quand il répond.
 */
import { bump, clamp, easeOutCubic, lerp, smoothstep } from '../math';
import type { OrbPhase } from '../orb/types';
import type { RowPose, SpeechMarkPose } from './shape';

const { abs, max, min, round, sin } = Math;

/** Durée du fondu vers chaque état, en secondes. */
const ENTER: Record<OrbPhase, number> = {
  idle: 0.7,
  speaking: 0.45,
  listening: 0.55,
  thinking: 0.55,
  done: 0.6,
  error: 0.5,
  hello: 0,
  folded: 0.6,
  awake: 0.45,
  ready: 0.6,
};
/** Un état installé depuis longtemps : ni entrée, ni fondu. */
const SETTLED = 60;
/** Au-delà, les états les plus anciens d'une suite très rapide sont oubliés. */
const MAX_STEPS = 6;

/** Le niveau garde une demi-seconde de mémoire, à pas fixe. */
const LEVEL_RATE = 60;
const LEVEL_MEMORY = 48;

/** Le texte de la bulle, au repos : bord gauche, hauteurs, demi-longueurs. */
const LEFT = -28;
const ROW_Y = [-17, 1, 19] as const;
const REST = [28, 23, 11] as const;
const THICKNESS = 1.9;
/** Un point de réflexion. */
const DOT = 4.3;

/** Place de la lumière au repos : en haut à droite de la bulle. */
const REST_LIGHT = 0.62;

interface Frame {
  t: number;
  elapsed: number;
  level: (delay: number) => number;
}

function swell(t: number, seed: number): number {
  return 0.6 * sin(t * 0.91 + seed * 1.7) + 0.4 * sin(t * 1.44 - seed * 2.3);
}

/** Un battement doux, un peu moins d'une fois par seconde. */
function beat(t: number, delay = 0): number {
  return bump((((t * 0.75 - delay) % 1) + 1) % 1);
}

type RowIndex = 0 | 1 | 2;

function rowPose(phase: OrbPhase, i: RowIndex, { t, elapsed, level }: Frame): RowPose {
  const rest = REST[i];
  // La dernière ligne porte la lumière : c'est là que Hublot écrit.
  const text = (half: number, gold = i === 2 ? 1 : 0, opacity = 1): RowPose => ({
    x: LEFT + half,
    y: ROW_Y[i],
    half,
    radius: THICKNESS,
    gold,
    opacity,
  });
  switch (phase) {
    case 'idle':
      return text(rest + 1.6 * swell(t * 1.1, i + 2));
    case 'folded':
      return text(rest * 0.8, undefined, 0.8);
    case 'awake':
      return text(rest * (i === 2 ? 1.7 : 1.06) + sin(t * 2 + i));
    case 'ready': {
      const pulse = beat(t, i * 0.14);
      return text(rest * (1 + 0.12 * pulse), i === 2 ? 1 : pulse);
    }
    case 'thinking': {
      const hop = max(0, sin(t * 4.6 - i * 0.85)) ** 2;
      return { x: -19 + 19 * i, y: 1 - 9 * hop, half: DOT, radius: DOT, gold: hop, opacity: 1 };
    }
    case 'speaking': {
      // Chaque ligne entend la voix un peu après la précédente.
      const voice = level(i * 0.11);
      return text(rest * (0.45 + 0.7 * voice) + (i === 2 ? 12 * voice : 0));
    }
    case 'listening': {
      // C'est la personne qui écrit : les lignes passent à droite.
      const half = [22, 27, 9][i]! * (0.5 + 0.6 * level(i * 0.08));
      return { ...text(half), x: -LEFT - half };
    }
    case 'done':
      return { x: 0, y: 6, half: 0, radius: THICKNESS, gold: 0, opacity: 0 };
    case 'error':
      return i === 2
        ? { x: LEFT + DOT, y: ROW_Y[2], half: DOT, radius: DOT, gold: 0, opacity: 0.75 }
        : text([18, 12][i]!, 0, 0.75);
    case 'hello': {
      // Le texte arrive ligne à ligne, puis respire comme au repos.
      const written = easeOutCubic(clamp((elapsed - 1 - i * 0.22) / 0.55));
      const settled = smoothstep(2.2, 3.4, elapsed);
      return text(rest * written + 1.6 * swell(t * 1.1, i + 2) * settled);
    }
  }
}

export function speechMarkPose(phase: OrbPhase, frame: Frame): SpeechMarkPose {
  const { t, elapsed, level } = frame;
  const pose: SpeechMarkPose = {
    light: REST_LIGHT,
    spread: 0.1,
    traced: 1,
    closed: 0,
    check: 0,
    warn: 0,
    rows: [rowPose(phase, 0, frame), rowPose(phase, 1, frame), rowPose(phase, 2, frame)],
  };
  switch (phase) {
    case 'folded':
      return { ...pose, spread: 0.07 };
    case 'awake':
      return { ...pose, spread: 0.16 };
    case 'ready':
      return { ...pose, spread: 0.1 + 0.16 * beat(t) };
    case 'thinking':
      return { ...pose, light: REST_LIGHT + elapsed * 0.26, spread: 0.13 };
    case 'speaking':
      return { ...pose, spread: 0.1 + 0.08 * level(0) };
    case 'listening':
      return { ...pose, light: 0.86 };
    case 'done':
      return { ...pose, closed: 1, check: easeOutCubic(clamp((elapsed - 0.25) / 0.6)) };
    case 'error':
      return { ...pose, warn: 1, spread: 0.02 };
    case 'hello': {
      const traced = easeOutCubic(clamp(elapsed / 1.3));
      return { ...pose, traced, light: lerp(traced, REST_LIGHT, smoothstep(1.2, 2, elapsed)) };
    }
    default:
      return pose;
  }
}

function blendRow(from: RowPose, to: RowPose, t: number): RowPose {
  return {
    x: lerp(from.x, to.x, t),
    y: lerp(from.y, to.y, t),
    half: lerp(from.half, to.half, t),
    radius: lerp(from.radius, to.radius, t),
    gold: lerp(from.gold, to.gold, t),
    opacity: lerp(from.opacity, to.opacity, t),
  };
}

export function blendSpeechMark(
  from: SpeechMarkPose,
  to: SpeechMarkPose,
  t: number,
): SpeechMarkPose {
  // La lumière prend le chemin le plus court, même après dix tours de bulle.
  const gap = to.light - from.light;
  return {
    light: from.light + (gap - round(gap)) * t,
    spread: lerp(from.spread, to.spread, t),
    traced: lerp(from.traced, to.traced, t),
    closed: lerp(from.closed, to.closed, t),
    check: lerp(from.check, to.check, t),
    warn: lerp(from.warn, to.warn, t),
    rows: [
      blendRow(from.rows[0], to.rows[0], t),
      blendRow(from.rows[1], to.rows[1], t),
      blendRow(from.rows[2], to.rows[2], t),
    ],
  };
}

function easeInOut(t: number): number {
  const x = clamp(t);
  return x * x * x * (x * (x * 6 - 15) + 10);
}

interface Step {
  phase: OrbPhase;
  at: number;
}

export class SpeechMarkEngine {
  private steps: Step[];
  private now = 0;
  private readonly levels = new Float32Array(LEVEL_MEMORY);
  private head = 0;
  private sinceLevel = 0;

  /** `greets` : se présente une fois, la bulle se dessine puis le texte arrive. */
  constructor(phase: OrbPhase, greets = false) {
    this.steps =
      greets && phase === 'idle' ? [{ phase: 'hello', at: 0 }] : [{ phase, at: -SETTLED }];
  }

  /** L'état en cours. */
  get phase(): OrbPhase {
    const last = this.steps[this.steps.length - 1];
    return last && last.phase !== 'hello' ? last.phase : 'idle';
  }

  /** Change d'état : le nouveau se fond dans ceux qui jouent encore. */
  setPhase(phase: OrbPhase): void {
    if (phase === this.phase) return;
    this.steps = [...this.steps.slice(1 - MAX_STEPS), { phase, at: this.now }];
  }

  /** Avance l'horloge de `dt` secondes, avec le niveau lissé du moment. */
  advance(dt: number, level: number): void {
    this.now += dt;
    this.sinceLevel += dt * LEVEL_RATE;
    while (this.sinceLevel >= 1) {
      this.sinceLevel -= 1;
      this.head = (this.head + 1) % LEVEL_MEMORY;
      this.levels[this.head] = clamp(level);
    }
    const last = this.steps[this.steps.length - 1];
    if (this.steps.length > 1 && last && this.now - last.at > ENTER[last.phase]) {
      this.steps = [last];
    }
  }

  /** La pose de l'instant. */
  sample(): SpeechMarkPose {
    const at = (step: Step) =>
      speechMarkPose(step.phase, {
        t: this.now,
        elapsed: max(0, this.now - step.at),
        level: (delay) => this.levelAt(delay),
      });
    const [first, ...rest] = this.steps as [Step, ...Step[]];
    let pose = at(first);
    for (const step of rest) {
      const weight = easeInOut((this.now - step.at) / ENTER[step.phase]);
      if (weight >= 1) pose = at(step);
      else if (weight > 0) pose = blendSpeechMark(pose, at(step), weight);
    }
    return pose;
  }

  private levelAt(delay: number): number {
    const back = min(LEVEL_MEMORY - 1, max(0, round(delay * LEVEL_RATE)));
    return this.levels[(this.head - back + LEVEL_MEMORY) % LEVEL_MEMORY] ?? 0;
  }
}

/** La pose fixe d'un état, quand le mouvement est réduit : rien ne bouge, tout se lit. */
export function stillSpeechMark(phase: OrbPhase): SpeechMarkPose {
  // La réflexion se fige sur un point levé, la lumière à mi-tour.
  const thinking = phase === 'thinking';
  return speechMarkPose(phase === 'hello' ? 'idle' : phase, {
    t: thinking ? 0.45 : 0,
    elapsed: thinking ? 0.45 : SETTLED,
    level: (delay) => 0.5 * (0.75 + 0.5 * abs(sin(delay * 17))),
  });
}
