/**
 * Les orbes des recruteurs : une variante par heure du jour, donc par type
 * d'entretien (DESIGN.md, « Les heures du hublot »). Chacune compose, état par
 * état, des variantes de l'entretien, avec son propre tempo : on reconnaît un
 * recruteur à la façon dont son trait parle, écoute et réfléchit, sans quitter
 * le rond bleu (le Large, pour tous). La couleur de ses étincelles vient du
 * soleil de son heure ; elle est réglée par l'appelant (variable CSS de l'orbe).
 */
import { ABSORBED_REVEAL, spiralVia } from '../poses';
import type { OrbFrameContext, OrbPose, OrbState, OrbStateDefinition, OrbVariant } from '../types';
import { balanceVariant } from './balance';
import { cometVariant } from './comet';
import { cordVariant } from './cord';
import { echoVariant } from './echo';
import { helixVariant } from './helix';
import { loopsVariant } from './loops';
import { orbitVariant } from './orbit';
import { pointVariant } from './point';
import { waveVariant } from './wave';

/** L'état `state` de `variant`, ou celui de la variante de base. */
function stateOf(variant: OrbVariant, state: OrbState): OrbStateDefinition {
  return variant.states[state] ?? waveVariant.states[state];
}

function atTempo(
  pose: (context: OrbFrameContext) => OrbPose,
  tempo: number,
): (context: OrbFrameContext) => OrbPose {
  return (context) => pose({ ...context, t: context.t * tempo });
}

/**
 * Accélère ou ralentit un état : seule l'horloge `t` (ondulations,
 * respirations) change de vitesse ; `elapsed`, qui règle les entrées et la
 * gerbe de la réussite, reste en secondes réelles.
 */
export function withTempo(definition: OrbStateDefinition, tempo: number): OrbStateDefinition {
  if (tempo === 1) return definition;
  const scaled: OrbStateDefinition = { ...definition, pose: atTempo(definition.pose, tempo) };
  if (definition.via) scaled.via = atTempo(definition.via, tempo);
  return scaled;
}

/**
 * Pose de passage d'une question : le trait s'enroule en spirale et se
 * résorbe dans la forme, qui reste un instant vide, puis il se déroule en
 * parole. Comme une respiration avant de parler.
 */
export function questionVia(context: OrbFrameContext): OrbPose {
  return { ...spiralVia(context), reveal: ABSORBED_REVEAL };
}

/** Durée du passage vers la parole (spirale résorbée, puis déroulée). */
const QUESTION_ENTER = 1.3;

interface RecruiterRecipe {
  id: string;
  label: string;
  description: string;
  /** Pour chaque état, la variante qui le joue (la base sinon). */
  from: Partial<Record<OrbState, OrbVariant>>;
  /** Vitesse de l'horloge : au-dessus de 1, plus vif ; en dessous, plus posé. */
  tempo: number;
}

function recruiterVariant({ id, label, description, from, tempo }: RecruiterRecipe): OrbVariant {
  const states: Partial<Record<OrbState, OrbStateDefinition>> = {};
  for (const state of Object.keys(waveVariant.states) as OrbState[]) {
    states[state] = withTempo(stateOf(from[state] ?? waveVariant, state), tempo);
  }
  // Chaque question commence par une spirale résorbée : le passage de témoin se voit.
  const speaking = states.speaking;
  if (speaking) states.speaking = { ...speaking, via: questionVia, enter: QUESTION_ENTER };
  return { id, label, description, states };
}

/** Matin, entretien RH (Claire) : accueillante. */
export const morningVariant = recruiterVariant({
  id: 'morning',
  label: 'Matin',
  description:
    "Claire, entretien RH : accueillante. Une onde douce pour parler, un anneau attentif pour écouter, l'écriture pour réfléchir.",
  from: { listening: echoVariant, done: echoVariant },
  tempo: 1,
});

/** Midi, entretien technique (Thomas) : précis. */
export const noonVariant = recruiterVariant({
  id: 'noon',
  label: 'Midi',
  description:
    "Thomas, entretien technique : précis. Une corde qui vibre pour parler, un point sur l'horizon pour écouter, une orbite pour réfléchir.",
  from: {
    speaking: cordVariant,
    listening: pointVariant,
    thinking: orbitVariant,
    done: orbitVariant,
  },
  tempo: 1.12,
});

/** Après-midi, entretien mixte (Nadia) : vive. */
export const afternoonVariant = recruiterVariant({
  id: 'afternoon',
  label: 'Après-midi',
  description:
    "Nadia, entretien mixte : vive. Une hélice autour de la forme pour parler, une boucle qui parcourt l'horizon, une forme qui se dédouble.",
  from: {
    idle: helixVariant,
    speaking: helixVariant,
    listening: loopsVariant,
    thinking: loopsVariant,
    done: loopsVariant,
  },
  tempo: 1,
});

/** Fin de journée, bilan annuel (Marc) : posé. */
export const eveningVariant = recruiterVariant({
  id: 'evening',
  label: 'Fin de journée',
  description:
    'Marc, bilan annuel : posé. Une onde lente, un anneau attentif, une comète qui tourne autour de la forme.',
  from: { listening: echoVariant, thinking: cometVariant, done: cometVariant },
  tempo: 0.9,
});

/** Crépuscule, négociation salariale (Isabelle) : mesurée. */
export const duskVariant = recruiterVariant({
  id: 'dusk',
  label: 'Crépuscule',
  description:
    'Isabelle, négociation salariale : mesurée. Une corde grave, un point pour écouter, une balance qui pèse le pour et le contre.',
  from: {
    speaking: cordVariant,
    listening: pointVariant,
    thinking: balanceVariant,
    done: orbitVariant,
  },
  tempo: 0.85,
});

/** Les cinq orbes de recruteurs, dans l'ordre de la journée. */
export const RECRUITER_VARIANTS = [
  morningVariant,
  noonVariant,
  afternoonVariant,
  eveningVariant,
  duskVariant,
] as const;
