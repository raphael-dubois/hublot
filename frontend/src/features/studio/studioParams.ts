/**
 * Réglages du Studio lus dans l'adresse, pour partager une vue ou l'enregistrer :
 * `/studio?state=thinking&variant=dusk&tone=day&size=240&voice=1`.
 * `solo=1` n'affiche que l'orbe (enregistrements vidéo), `tour=1` enchaîne
 * les états tout seul.
 */
import { clamp } from '../../motion/math';
import { ORB_STATES, type OrbState } from '../../motion/orb/types';
import { DEFAULT_ORB_VARIANT, ORB_VARIANTS } from '../../motion/orb/variants';

export type StudioTone = 'night' | 'day';

export interface StudioParams {
  state: OrbState;
  variant: string;
  tone: StudioTone;
  size: number;
  level: number;
  voice: boolean;
  solo: boolean;
  tour: boolean;
}

export const STUDIO_SIZE = { min: 24, max: 320, initial: 200 } as const;

function isOrbState(value: string | null): value is OrbState {
  return ORB_STATES.some((state) => state === value);
}

export function readStudioParams(search: URLSearchParams): StudioParams {
  const state = search.get('state');
  const variant = search.get('variant');
  const size = Number(search.get('size'));
  const level = Number(search.get('level'));
  return {
    state: isOrbState(state) ? state : 'idle',
    variant:
      ORB_VARIANTS.some((v) => v.id === variant) && variant ? variant : DEFAULT_ORB_VARIANT.id,
    tone: search.get('tone') === 'day' ? 'day' : 'night',
    size:
      Number.isFinite(size) && size > 0
        ? Math.round(clamp(size, STUDIO_SIZE.min, STUDIO_SIZE.max))
        : STUDIO_SIZE.initial,
    level: search.has('level') && Number.isFinite(level) ? clamp(level) : 0.5,
    voice: search.get('voice') === '1',
    solo: search.get('solo') === '1',
    tour: search.get('tour') === '1',
  };
}
