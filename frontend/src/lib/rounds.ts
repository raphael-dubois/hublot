/**
 * Tour qu'une simulation prépare, d'après les entretiens réels déclarés pour la
 * même candidature. La règle est celle du backend (`real_interviews::round_to_prepare`).
 */
import type { RealInterview } from '../api/types';

type Declared = Pick<RealInterview, 'date' | 'outcome' | 'round_number'>;

/**
 * Le prochain entretien prévu, aujourd'hui ou plus tard ; sinon le tour qui suit
 * le dernier ; sinon le premier.
 */
export function roundToPrepare(interviews: readonly Declared[], today: string): number {
  const [next] = interviews
    .filter(({ date, outcome }) => outcome === 'pending' && date >= today)
    .sort((a, b) => a.date.localeCompare(b.date) || a.round_number - b.round_number);
  return next?.round_number ?? Math.max(0, ...interviews.map((i) => i.round_number)) + 1;
}
