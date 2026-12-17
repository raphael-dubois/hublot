/**
 * Un niveau « à impulsions » pour l'orbe de l'assistant, qui n'a pas de micro :
 * chaque touche frappée par la personne (ou chaque morceau de réponse reçu)
 * donne une impulsion, qui retombe ensuite toute seule. L'orbe le lit comme
 * un niveau sonore (`getLevel`) : elle « écoute » la frappe et « parle » au
 * rythme du texte qui arrive.
 */
import { clamp } from './math';

export interface PulseLevel {
  /** Ajoute une impulsion à l'instant `now` (secondes). */
  pulse: (now: number, gain?: number) => void;
  /** Niveau à l'instant `now`, de 0 à 1. */
  value: (now: number) => number;
}

/**
 * `decay` : constante de temps de la retombée, en secondes ; `gain` :
 * hauteur d'une impulsion. Les impulsions rapprochées s'additionnent, sans
 * dépasser 1.
 */
export function createPulseLevel(decay = 0.22, gain = 0.45): PulseLevel {
  let level = 0;
  let at = Number.NEGATIVE_INFINITY;
  const value = (now: number) => {
    if (!Number.isFinite(at) || now < at) return clamp(level);
    return clamp(level * Math.exp(-(now - at) / decay));
  };
  return {
    pulse: (now, amount = gain) => {
      level = clamp(value(now) + amount);
      at = now;
    },
    value,
  };
}
