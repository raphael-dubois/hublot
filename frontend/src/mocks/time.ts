/**
 * Utilitaires de dates du backend simulé, aux formats du contrat :
 * horodatages ISO 8601 en UTC sans millisecondes, dates seules `YYYY-MM-DD`.
 */

/** Horodatage courant, ex. `2026-11-30T14:05:00Z`. */
export function nowIso(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** Date locale du jour au format `YYYY-MM-DD`. */
export function todayIso(): string {
  return toDateOnly(new Date());
}

/** Formate une date locale en `YYYY-MM-DD`. */
export function toDateOnly(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Ajoute `days` jours à une date seule (`YYYY-MM-DD`) ou à un horodatage ISO,
 * en conservant le format d'entrée.
 */
export function addDays(value: string, days: number): string {
  if (DATE_ONLY.test(value)) {
    const [y, m, d] = value.split('-').map(Number) as [number, number, number];
    return toDateOnly(new Date(y, m - 1, d + days));
  }
  const date = new Date(value);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** Prochain minuit UTC, moment où le quota quotidien est réinitialisé. */
export function nextUtcMidnight(): string {
  const now = new Date();
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  return next.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** Jour UTC courant (`YYYY-MM-DD`), clé du compteur de quota. */
export function utcDay(): string {
  return new Date().toISOString().slice(0, 10);
}
