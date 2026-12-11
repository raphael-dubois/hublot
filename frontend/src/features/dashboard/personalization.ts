/**
 * Phrases personnalisées du tableau de bord : salutation, cap, progression.
 * Sobres et factuelles : le prénom, le cap et la tendance, sans en faire trop.
 */
import type { ContractType, Profile } from '../../api/types';
import { formatMonth } from '../../lib/dates';

/** Types de contrat tels qu'on les écrit dans une phrase (« en CDI ou en alternance »). */
const CONTRACT_IN_SENTENCE: Partial<Record<ContractType, string>> = {
  cdi: 'CDI',
  cdd: 'CDD',
  internship: 'stage',
  apprenticeship: 'alternance',
  freelance: 'freelance',
};

/** « Bonjour » en journée, « Bonsoir » à partir de 18 h. */
export function greeting(now: Date = new Date()): string {
  return now.getHours() >= 18 ? 'Bonsoir' : 'Bonjour';
}

/**
 * Met en minuscule l'initiale d'un intitulé placé en milieu de phrase.
 * Un premier mot en casse mixte ou en sigle (« DevOps », « RH ») reste intact.
 */
function lowerFirst(text: string): string {
  const firstWord = text.split(/\s+/)[0] ?? '';
  if (/[A-ZÀ-Þ]/.test(firstWord.slice(1))) return text;
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/** Phrase de cap, ou `null` si le profil ne permet pas d'en écrire une. */
export function capSentence(profile: Profile | undefined): string | null {
  if (!profile) return null;
  if (profile.situation === 'employed' && profile.current_job) {
    // `company` et `since` sont facultatifs côté API (contrat, objet Profile).
    const { title, company, since } = profile.current_job;
    const companyPart = company ? ` chez ${company}` : '';
    const sincePart = since ? ` depuis ${formatMonth(since)}` : '';
    return `Vous êtes ${lowerFirst(title)}${companyPart}${sincePart}.`;
  }
  if (!profile.target_role) return null;
  const contracts = profile.contract_types
    .map((c) => CONTRACT_IN_SENTENCE[c])
    .filter((c): c is string => Boolean(c));
  const contractPart = contracts.length > 0 ? ` en ${contracts.join(' ou en ')}` : '';
  const placePart = profile.location ? `, ${profile.location}` : '';
  return `Votre cap : ${lowerFirst(profile.target_role)}${contractPart}${placePart}.`;
}

/** Phrase de progression à partir de `trend` (`null` sous 4 entretiens terminés). */
export function trendSentence(trend: number | null | undefined): string | null {
  if (trend === null || trend === undefined) return null;
  if (trend > 0)
    return `Vos trois derniers entretiens gagnent ${trend} point${trend > 1 ? 's' : ''} sur les trois précédents.`;
  if (trend < 0) {
    const value = Math.abs(trend);
    return `Vos trois derniers entretiens perdent ${value} point${value > 1 ? 's' : ''} : un nouvel entraînement remettra le cap.`;
  }
  return 'Votre score est stable sur vos six derniers entretiens.';
}
