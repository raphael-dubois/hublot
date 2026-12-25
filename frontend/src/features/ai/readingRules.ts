/**
 * Règles de la lecture automatique des annonces : laquelle lire ensuite, à quel
 * rythme, et quand renoncer. Rien ici ne dépend de React.
 *
 * La clé Gemini est celle de la personne, et son offre gratuite est limitée :
 * une annonce ne doit jamais pouvoir y puiser en boucle. Chacune a donc droit à
 * deux lectures par jour, que le navigateur compte d'une visite à l'autre.
 */
import type { OfferToRead } from '../../api/applications';
import { isApiError } from '../../api/client';

/** Pause après une lecture : l'offre gratuite accepte une dizaine d'appels par minute. */
export const PAUSE_MS = 6_000;
/** Pause après un échec, multipliée par le nombre d'échecs de suite. */
export const FAILURE_PAUSE_MS = 30_000;
/** Échecs de suite avant de renoncer jusqu'à la prochaine visite. */
export const MAX_FAILURES_IN_A_ROW = 3;
/** Lectures par version d'annonce et par jour. */
export const MAX_ATTEMPTS = 2;

const DAY_MS = 24 * 60 * 60 * 1000;
const STORAGE_KEY = 'hublot.offer-readings';

/** Lectures de la journée, réussies ou non, par version d'annonce. */
export type Attempts = Record<string, { count: number; at: number }>;

/** Une annonce modifiée est une nouvelle version : elle repart de zéro. */
export function offerVersion({ id, updated_at }: OfferToRead): string {
  return `${id} ${updated_at}`;
}

export function loadAttempts(): Attempts {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Attempts;
    const today = Object.entries(stored).filter(([, { at }]) => Date.now() - at < DAY_MS);
    return Object.fromEntries(today);
  } catch {
    // Stockage indisponible ou illisible : on repart sans mémoire.
    return {};
  }
}

function save(attempts: Attempts): Attempts {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(attempts));
  } catch {
    // Stockage indisponible : la mémoire dure le temps de la visite.
  }
  return attempts;
}

export function recordAttempt(offer: OfferToRead): Attempts {
  const attempts = loadAttempts();
  const version = offerVersion(offer);
  const count = (attempts[version]?.count ?? 0) + 1;
  return save({ ...attempts, [version]: { count, at: Date.now() } });
}

export function forgetAttempts(): Attempts {
  return save({});
}

/** Annonces que l'on peut encore lire aujourd'hui. */
export function readable(offers: readonly OfferToRead[], attempts: Attempts): OfferToRead[] {
  return offers.filter((offer) => (attempts[offerVersion(offer)]?.count ?? 0) < MAX_ATTEMPTS);
}

/**
 * Prochaine annonce : une de celles que la personne regarde, sinon la première
 * parmi les moins essayées. Une annonce qui échoue laisse ainsi passer les autres.
 */
export function nextOffer(
  offers: readonly OfferToRead[],
  attempts: Attempts,
  viewed: readonly (string | null | undefined)[],
): OfferToRead | undefined {
  const rank = (offer: OfferToRead) =>
    viewed.includes(offer.id) ? -1 : (attempts[offerVersion(offer)]?.count ?? 0);
  return readable(offers, attempts).sort((a, b) => rank(a) - rank(b))[0];
}

/** Sans clé valable ou sans session, chaque appel échouerait : inutile d'insister. */
export function stopsReading(error: unknown): boolean {
  return (
    isApiError(error, 'AI_KEY_INVALID') ||
    isApiError(error, 'AI_NOT_CONFIGURED') ||
    isApiError(error, 'UNAUTHENTICATED')
  );
}
