/**
 * L'orbe de chaque recruteur. Chaque type d'entretien a son heure du jour
 * (`hourForKind`, DESIGN.md « Les heures du hublot »). Toutes les orbes ont le
 * même cadre et la même eau ; un recruteur se reconnaît à :
 * - son tempérament : une variante d'orbe par heure (`motion/orb/variants.ts`),
 *   c'est-à-dire la hauteur de son soleil, la place de la lumière sur le cadre
 *   et son allure ;
 * - le rythme de sa voix quand elle est simulée ;
 * - la couleur du soleil de son heure.
 */
import type { CSSProperties } from 'react';
import type { MockKind } from '../../../api/types';
import { HOURS, type PortholeHour, hourForKind } from '../../../components/portholeHours';

export interface RecruiterOrb {
  hour: PortholeHour;
  /** Identifiant de la variante d'orbe (une par heure). */
  variant: PortholeHour;
  /** Couleur du soleil et de la lumière : celle de son heure. */
  sun: string;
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
  return { hour, variant: hour, sun: HOURS[hour].sun, voiceSeed: VOICE_SEEDS[hour] };
}

export function recruiterOrbFor(kind: MockKind): RecruiterOrb {
  return recruiterOrbForHour(hourForKind[kind]);
}

/** Les variables CSS de l'orbe pour ce recruteur (à passer en `style`) : seul le soleil change. */
export function recruiterOrbStyle(orb: RecruiterOrb): CSSProperties {
  return { '--orb-sun': orb.sun } as CSSProperties;
}
