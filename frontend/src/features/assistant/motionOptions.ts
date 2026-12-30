/**
 * Le mouvement de Hublot AI, l'assistant : les variantes de chaque animation,
 * comparées dans le Studio, et celle que l'application emploie (`APP_MOTION`),
 * une seule par usage (DESIGN.md, section 7).
 */
import type { PanelTransition } from '../../motion/assistant/panelTransitions';

/** Ouverture et fermeture : la fenêtre ou la colonne naît du bouton et y rentre. */
export const PANEL_TRANSITIONS = [
  { id: 'morph', label: 'Métamorphose' },
  { id: 'trace', label: 'Tracé' },
  { id: 'horizon', label: 'Horizon' },
  { id: 'tide', label: 'Marée' },
] as const satisfies readonly { id: PanelTransition; label: string }[];

/** Ce qui accompagne le signe de la conversation jusqu'au premier mot. */
export const THINKING_LABELS = [
  { id: 'text', label: 'Italique seul' },
  { id: 'pill', label: 'Pastille' },
  { id: 'writing', label: 'Écriture' },
  { id: 'wave', label: 'Onde' },
  { id: 'loop', label: 'Boucle' },
  { id: 'spiral', label: 'Spirale' },
] as const;
export type ThinkingLabel = (typeof THINKING_LABELS)[number]['id'];

/** L'arrivée du texte de la réponse. */
export const ANSWER_STREAMS = [
  { id: 'words-quill', label: 'Mots et petite bulle' },
  { id: 'words', label: 'Mots en fondu' },
  { id: 'quill', label: 'Petite bulle seule' },
  { id: 'plain', label: 'Sans effet' },
] as const;
export type AnswerStream = (typeof ANSWER_STREAMS)[number]['id'];

/** L'accueil, une fois par ouverture. */
export const WELCOMES = [
  { id: 'orb', label: 'La bulle se dessine' },
  { id: 'bubble', label: 'Soleil dans la bulle' },
  { id: 'still', label: 'Fixe' },
] as const;
export type WelcomeStyle = (typeof WELCOMES)[number]['id'];

/** Hublot replié, au survol et au focus. */
export const LAUNCHER_HOVERS = [
  { id: 'wake', label: 'Éveil' },
  { id: 'listen', label: 'Écoute' },
  { id: 'lift', label: 'Envol' },
  { id: 'none', label: 'Filet seul' },
] as const;
export type LauncherHover = (typeof LAUNCHER_HOVERS)[number]['id'];

/** Le signal d'une réponse arrivée fenêtre fermée. */
export const READY_SIGNALS = [
  { id: 'light', label: 'Lumière sur la bulle' },
  { id: 'dot', label: 'Pastille et onde' },
  { id: 'ripple', label: 'Onde seule' },
  { id: 'nudge', label: 'Trois petits signes' },
  { id: 'none', label: 'Aucun' },
] as const;
export type ReadySignal = (typeof READY_SIGNALS)[number]['id'];

export interface AssistantMotion {
  transition: PanelTransition;
  thinking: ThinkingLabel;
  stream: AnswerStream;
  welcome: WelcomeStyle;
  hover: LauncherHover;
  ready: ReadySignal;
}

/** Les choix de l'application (argumentés dans DESIGN.md, section 7). */
export const APP_MOTION: AssistantMotion = {
  transition: 'horizon',
  thinking: 'text',
  stream: 'words-quill',
  welcome: 'orb',
  hover: 'wake',
  ready: 'light',
};

/** Nom du bouton replié : il dit aussi quand Hublot répond ou a répondu. */
export function launcherLabel(busy: boolean, ready: boolean): string {
  if (busy) return 'Ouvrir Hublot AI, qui répond';
  if (ready) return 'Ouvrir Hublot AI, sa réponse est prête';
  return "Ouvrir Hublot AI, l'assistant";
}
