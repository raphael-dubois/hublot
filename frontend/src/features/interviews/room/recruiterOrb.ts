/**
 * L'orbe de chaque recruteur. Chaque type d'entretien a son heure du jour
 * (`hourForKind`, DESIGN.md « Les heures du hublot »). Toutes les orbes
 * restent du même bleu, le Large ; un recruteur se reconnaît à :
 * - son tempérament : une variante d'orbe par heure
 *   (`motion/orb/variants/recruiters.ts`), c'est-à-dire sa façon de parler,
 *   d'écouter et de réfléchir, et son tempo ;
 * - le rythme de sa voix quand elle est simulée ;
 * - la couleur de ses étincelles, à la réussite : le soleil de son heure.
 */
import type { CSSProperties } from 'react';
import type { MockKind } from '../../../api/types';
import { HOURS, type PortholeHour, hourForKind } from '../../../components/portholeHours';

export interface RecruiterOrb {
  hour: PortholeHour;
  /** Identifiant de la variante d'orbe (une par heure). */
  variant: PortholeHour;
  /** Couleur des étincelles de la réussite : le soleil de son heure. */
  spark: string;
  /** Graine de la voix simulée : chaque recruteur a son propre débit. */
  voiceSeed: number;
}

const VOICE_SEEDS: Record<PortholeHour, number> = {
  morning: 11,
  noon: 23,
  afternoon: 37,
  evening: 41,
  dusk: 53,
};

export function recruiterOrbForHour(hour: PortholeHour): RecruiterOrb {
  return { hour, variant: hour, spark: HOURS[hour].sun, voiceSeed: VOICE_SEEDS[hour] };
}

export function recruiterOrbFor(kind: MockKind): RecruiterOrb {
  return recruiterOrbForHour(hourForKind[kind]);
}

/** Les variables CSS de l'orbe pour ce recruteur (à passer en `style`). La forme garde le Large. */
export function recruiterOrbStyle(orb: RecruiterOrb): CSSProperties {
  return { '--orb-spark': orb.spark } as CSSProperties;
}
