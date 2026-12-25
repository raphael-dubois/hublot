/**
 * Vocabulaire de l'orbe, « L'Aube » : ses états, ce que chacun fait du soleil,
 * de l'horizon, de la lumière du cadre et des lignes d'eau.
 */

/** États de l'orbe. L'appelant annonce l'état en texte (`aria-live`) : l'orbe est décorative. */
export const ORB_STATES = ['idle', 'speaking', 'listening', 'thinking', 'done', 'error'] as const;
export type OrbState = (typeof ORB_STATES)[number];

/** Ce que l'orbe repliée ajoute : elle veille, s'éveille au survol, signale une réponse. */
export const ORB_MOODS = ['folded', 'awake', 'ready'] as const;
export type OrbMood = (typeof ORB_MOODS)[number];

/** Tout ce que le moteur sait jouer ; `hello` est l'accueil, joué une fois à l'apparition. */
export type OrbPhase = OrbState | OrbMood | 'hello';

/** Le tempérament d'une orbe : son heure du jour et son allure. */
export interface OrbVariant {
  /** Identifiant stable, en anglais (`hublot`, `morning`…). */
  id: string;
  /** Nom affiché dans le Studio. */
  label: string;
  /** Une phrase : ce que la variante a de particulier. */
  description: string;
  /** Hauteur du soleil au repos, par rapport à l'horizon (négatif : au-dessus). */
  sun: number;
  /** Place de la lumière sur le cadre au repos, en radians (0 : à droite, sens horaire). */
  light: number;
  /** Vitesse de la lumière quand l'orbe réfléchit. */
  tempo: number;
  /** Ampleur de la houle. */
  sway: number;
  /** Joue l'accueil à l'apparition : la lumière dessine le cadre, le soleil sort de l'eau. */
  hello?: boolean;
  /** Avant de parler, le soleil passe sous l'horizon : une question commence. */
  dips?: boolean;
}

/** Ce que reçoit une pose pour se calculer. */
export interface OrbFrame {
  /** Horloge de l'orbe, en secondes. Elle s'arrête quand l'orbe est hors écran. */
  t: number;
  /** Secondes écoulées depuis l'entrée dans l'état. */
  elapsed: number;
  /** Niveau sonore lissé (0 à 1), tel qu'il était il y a `delay` secondes. */
  level: (delay: number) => number;
  variant: OrbVariant;
}

/** Le ciel : cadre, lumière, soleil, horizon. Deux poses s'interpolent champ à champ. */
export interface SkyPose {
  /** Hauteur de l'horizon. */
  horizon: number;
  /** Hauteur du soleil, depuis l'horizon. */
  sunY: number;
  sunRadius: number;
  /** Place de la lumière sur le cadre, en radians. */
  light: number;
  /** Étendue de la lumière, en radians. */
  spread: number;
  /** Éclat des halos (1 au repos). */
  glow: number;
  /** De 0 à 1 : le soleil vire au rouge Bâbord. */
  warn: number;
  /** De 0 à 1 : le cadre se ferme et l'eau se retire. */
  closed: number;
  /** De 0 à 1 : la coche se dessine. */
  check: number;
  /** De 0 à 1 : portion dessinée du cadre. */
  traced: number;
}

/** Une ligne d'eau, avec le reflet du soleil en son milieu. */
export interface WaterPose {
  x: number;
  /** Demi-largeur. */
  half: number;
  /** Part de la ligne qui porte le reflet, de 0 à 1. */
  shine: number;
  opacity: number;
}
