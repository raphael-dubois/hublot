/**
 * Le moteur de l'orbe : il sait dans quel état elle est, depuis quand, et
 * comment passer d'un état à l'autre. Aucune dépendance au DOM ni à React :
 * on lui donne l'heure (`now`, en secondes) et le niveau sonore, il rend la
 * pose de l'image. C'est ce qui le rend testable.
 *
 * Une transition ne coupe jamais le trait : la pose courante est figée, puis
 * interpolée point à point vers la pose (vivante) du nouvel état. Si l'état
 * d'arrivée a une pose de passage (`via`), le trait s'y enroule d'abord, puis
 * s'en déroule.
 */
import { lerpBlob } from '../blob';
import { clamp, easeInOutCubic, lerp } from '../math';
import { lerpStroke } from '../stroke';
import type { OrbFrameContext, OrbPose, OrbState, OrbStateDefinition, OrbVariant } from './types';
import { baseOrbVariant } from './variants';

/** Durée d'une métamorphose sans pose de passage, en secondes. */
export const DEFAULT_ENTER = 0.7;
/** Durée d'une métamorphose avec pose de passage. */
export const DEFAULT_ENTER_VIA = 1.2;
/** Durée du passage d'une variante à une autre (Studio). */
export const VARIANT_SWITCH = 0.6;

/** La définition d'un état pour une variante, ou celle de la variante de base. */
export function resolveOrbState(variant: OrbVariant, state: OrbState): OrbStateDefinition {
  return variant.states[state] ?? baseOrbVariant.states[state];
}

/** Interpolation de deux poses, champ à champ. */
export function blendPose(from: OrbPose, to: OrbPose, t: number): OrbPose {
  return {
    stroke: lerpStroke(from.stroke, to.stroke, t),
    reveal: [lerp(from.reveal[0], to.reveal[0], t), lerp(from.reveal[1], to.reveal[1], t)],
    blob: lerpBlob(from.blob, to.blob, t),
    sparks: lerp(from.sparks, to.sparks, t),
  };
}

function clonePose(pose: OrbPose): OrbPose {
  return { ...pose, stroke: pose.stroke.slice(), blob: { ...pose.blob }, reveal: [...pose.reveal] };
}

/** Contexte de la pose fixe (mouvement réduit) : l'état est installé depuis longtemps. */
export function stillContext(definition: OrbStateDefinition): OrbFrameContext {
  return { t: 0, elapsed: 60, level: 0.45, ...definition.still };
}

/**
 * La pose fixe d'un état, affichée quand le mouvement est réduit : le trait
 * est entièrement dessiné, rien ne bouge, et la forme reste lisible.
 */
export function stillPose(variant: OrbVariant, state: OrbState): OrbPose {
  const definition = resolveOrbState(variant, state);
  return definition.pose(stillContext(definition));
}

interface Transition {
  from: OrbPose;
  start: number;
  duration: number;
  via?: OrbStateDefinition['via'];
}

export class OrbEngine {
  private variant: OrbVariant;
  private state: OrbState;
  private enteredAt: number;
  private transition: Transition | null = null;

  constructor(variant: OrbVariant, state: OrbState, now = 0) {
    this.variant = variant;
    this.state = state;
    this.enteredAt = now;
  }

  get currentState(): OrbState {
    return this.state;
  }

  get currentVariant(): OrbVariant {
    return this.variant;
  }

  /** Vrai tant qu'une métamorphose est en cours. */
  isTransitioning(now: number): boolean {
    return this.transition !== null && now - this.transition.start < this.transition.duration;
  }

  /** Change d'état : la pose actuelle est figée, puis se transforme en la nouvelle. */
  setState(state: OrbState, now: number, level = 0): void {
    if (state === this.state) return;
    const from = clonePose(this.sample(now, level));
    const definition = resolveOrbState(this.variant, state);
    this.state = state;
    this.enteredAt = now;
    this.transition = {
      from,
      start: now,
      duration: definition.enter ?? (definition.via ? DEFAULT_ENTER_VIA : DEFAULT_ENTER),
      via: definition.via,
    };
  }

  /** Change de variante sans changer d'état (comparaisons du Studio). */
  setVariant(variant: OrbVariant, now: number, level = 0): void {
    if (variant === this.variant) return;
    const from = clonePose(this.sample(now, level));
    this.variant = variant;
    this.transition = { from, start: now, duration: VARIANT_SWITCH };
  }

  /** La pose à l'instant `now` (secondes), pour un niveau sonore lissé `level`. */
  sample(now: number, level: number): OrbPose {
    const definition = resolveOrbState(this.variant, this.state);
    const context: OrbFrameContext = { t: now, elapsed: now - this.enteredAt, level: clamp(level) };
    const target = definition.pose(context);
    const transition = this.transition;
    if (!transition) return target;

    const p = transition.duration > 0 ? clamp((now - transition.start) / transition.duration) : 1;
    if (p >= 1) {
      this.transition = null;
      return target;
    }
    if (transition.via) {
      const via = transition.via(context);
      return p < 0.5
        ? blendPose(transition.from, via, easeInOutCubic(p * 2))
        : blendPose(via, target, easeInOutCubic(p * 2 - 1));
    }
    return blendPose(transition.from, target, easeInOutCubic(p));
  }
}
