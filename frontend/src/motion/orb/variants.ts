/**
 * Les tempéraments de l'orbe. Hublot AI, l'assistant, en a un ; chaque recruteur
 * a le sien, selon l'heure de son entretien (DESIGN.md, « Les heures du
 * hublot ») : la hauteur de son soleil et la place de la lumière sur le cadre
 * donnent l'heure, comme sur une horloge ; l'allure donne le caractère. La
 * couleur du soleil est réglée par l'appelant (`--orb-sun`).
 *
 * Pour en ajouter un : une entrée ci-dessous. Le Studio le montre aussitôt.
 */
import type { OrbVariant } from './types';

const HUBLOT = {
  id: 'hublot',
  label: 'Hublot',
  description: "L'assistant : un soleil à moitié levé, la lumière en haut à droite.",
  sun: -3,
  light: -0.8,
  tempo: 1,
  sway: 1,
} as const satisfies OrbVariant;

export const ORB_VARIANTS = [
  HUBLOT,
  {
    ...HUBLOT,
    id: 'hello',
    label: 'Bonjour',
    description: "L'accueil : la lumière dessine le cadre, puis le soleil sort de l'eau.",
    hello: true,
  },
  {
    id: 'morning',
    label: 'Matin',
    description: 'Claire, entretien RH : accueillante. Le soleil se lève, la lumière à gauche.',
    sun: -4,
    light: 2.9,
    tempo: 1,
    sway: 1.15,
    dips: true,
  },
  {
    id: 'noon',
    label: 'Midi',
    description: 'Thomas, entretien technique : précis. Le soleil est haut, la mer presque plate.',
    sun: -15,
    light: -Math.PI / 2,
    tempo: 1.15,
    sway: 0.25,
    dips: true,
  },
  {
    id: 'afternoon',
    label: 'Après-midi',
    description: 'Nadia, entretien mixte : vive. La lumière court plus vite, la houle est ample.',
    sun: -9,
    light: -0.6,
    tempo: 1.35,
    sway: 1.6,
    dips: true,
  },
  {
    id: 'evening',
    label: 'Fin de journée',
    description: 'Marc, entretien annuel : posé. Le soleil descend, la lumière prend son temps.',
    sun: -1.5,
    light: -0.28,
    tempo: 0.8,
    sway: 0.75,
    dips: true,
  },
  {
    id: 'dusk',
    label: 'Crépuscule',
    description:
      "Isabelle, négociation de salaire : mesurée. Le soleil touche l'eau, tout ralentit.",
    sun: 2,
    light: 0.14,
    tempo: 0.7,
    sway: 0.55,
    dips: true,
  },
] as const satisfies readonly OrbVariant[];

export const DEFAULT_ORB_VARIANT: OrbVariant = HUBLOT;

/** La variante `id`, ou celle de Hublot si l'identifiant est inconnu. */
export function getOrbVariant(id: string): OrbVariant {
  return ORB_VARIANTS.find((variant) => variant.id === id) ?? DEFAULT_ORB_VARIANT;
}
