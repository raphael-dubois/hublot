/**
 * Registre des variantes de l'orbe. Pour en ajouter une : créer son fichier
 * dans ce dossier (sur le modèle de `orbit.ts`), puis l'importer et l'ajouter
 * ci-dessous, une ligne chacun. Le Studio la montre aussitôt dans chaque état.
 */
import type { OrbVariant } from '../types';
import { helloVariant } from './hello';
import { horizonVariant } from './horizon';
import { loopsVariant } from './loops';
import { orbitVariant } from './orbit';
import { waveVariant } from './wave';

export { waveVariant as baseOrbVariant } from './wave';

export const ORB_VARIANTS = [
  waveVariant,
  loopsVariant,
  orbitVariant,
  horizonVariant,
  helloVariant,
] as const satisfies readonly OrbVariant[];

/** La variante `id`, ou la variante de base si l'identifiant est inconnu. */
export function getOrbVariant(id: string): OrbVariant {
  return ORB_VARIANTS.find((variant) => variant.id === id) ?? waveVariant;
}
