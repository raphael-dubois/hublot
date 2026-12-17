/**
 * Vocabulaire de l'orbe : ses états, la pose qu'elle prend à chaque image et
 * la forme d'une variante.
 */
import type { BlobPose } from '../blob';
import type { Stroke } from '../stroke';

/** États de l'orbe. L'appelant annonce l'état en texte (`aria-live`) : l'orbe est décorative. */
export const ORB_STATES = ['idle', 'speaking', 'listening', 'thinking', 'done', 'error'] as const;
export type OrbState = (typeof ORB_STATES)[number];

/** Ce que reçoit une variante pour calculer sa pose. */
export interface OrbFrameContext {
  /** Horloge de l'orbe, en secondes. Elle s'arrête quand l'orbe est hors écran. */
  t: number;
  /** Secondes écoulées depuis l'entrée dans l'état. */
  elapsed: number;
  /** Niveau sonore lissé, de 0 à 1 (voix du recruteur ou micro). */
  level: number;
}

/** Tout ce qui est dessiné à une image donnée. Deux poses s'interpolent champ à champ. */
export interface OrbPose {
  /** Le trait, toujours `STROKE_POINTS` points. */
  stroke: Stroke;
  /** Portion visible du trait (fractions de sa longueur) : il se dessine et s'efface. */
  reveal: readonly [number, number];
  /** La forme pleine (deux ronds, confondus ou non). */
  blob: BlobPose;
  /** Progression des étincelles de la réussite, de 0 à 1 ; 0 aussi une fois la gerbe finie. */
  sparks: number;
}

export interface OrbStateDefinition {
  /** La pose de l'état, à chaque image. Fonction pure. */
  pose: (context: OrbFrameContext) => OrbPose;
  /**
   * Pose de passage, empruntée en entrant dans l'état : le trait s'y enroule
   * (première moitié de la transition) puis s'en déroule (seconde moitié).
   */
  via?: (context: OrbFrameContext) => OrbPose;
  /** Durée de la métamorphose vers cet état, en secondes. */
  enter?: number;
  /** Contexte de la pose fixe affichée quand le mouvement est réduit. */
  still?: Partial<OrbFrameContext>;
}

export interface OrbVariant {
  /** Identifiant stable, en anglais (`wave`, `loops`…). */
  id: string;
  /** Nom affiché dans le Studio. */
  label: string;
  /** Une phrase : ce que la variante a de particulier. */
  description: string;
  /** États redéfinis par la variante ; les autres viennent de la variante de base. */
  states: Partial<Record<OrbState, OrbStateDefinition>>;
}

/** La variante de base définit tous les états. */
export interface BaseOrbVariant extends OrbVariant {
  states: Record<OrbState, OrbStateDefinition>;
}
