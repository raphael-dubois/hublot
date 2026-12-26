/**
 * Formatage des dates en français. Les dates seules (`YYYY-MM-DD`) et les
 * mois (`YYYY-MM`) du contrat sont lus en heure locale pour éviter qu'un
 * fuseau horaire ne décale le jour affiché.
 */

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_ONLY = /^(\d{4})-(\d{2})$/;

/** Convertit une date du contrat (date seule ou horodatage ISO) en `Date`. */
export function parseDate(value: string): Date {
  const day = DATE_ONLY.exec(value);
  if (day) return new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]));
  return new Date(value);
}

/** Vrai pour une date seule qui existe (`2026-02-31` n'existe pas). */
export function isDay(value: string): boolean {
  if (!DATE_ONLY.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

const dayFormat = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
const shortDayFormat = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});
const monthFormat = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });
const relativeFormat = new Intl.RelativeTimeFormat('fr', { numeric: 'auto' });

/** « 27 novembre 2026 ». */
export function formatDate(value: string): string {
  return dayFormat.format(parseDate(value));
}

/** « jeu. 3 déc. ». */
export function formatShortDay(value: string): string {
  return shortDayFormat.format(parseDate(value));
}

/** « mars 2025 » pour un mois `YYYY-MM`. */
export function formatMonth(value: string): string {
  const match = MONTH_ONLY.exec(value);
  if (!match) return value;
  return monthFormat.format(new Date(Number(match[1]), Number(match[2]) - 1, 1));
}

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Écart en jours entre aujourd'hui et `value` (négatif dans le passé). */
export function daysFromToday(value: string, now: Date = new Date()): number {
  return Math.round((startOfDay(parseDate(value)) - startOfDay(now)) / 86_400_000);
}

/** « hier », « aujourd'hui », « dans 3 jours », « il y a 2 semaines ». */
export function formatRelativeDay(value: string, now: Date = new Date()): string {
  const days = daysFromToday(value, now);
  if (Math.abs(days) < 7) return relativeFormat.format(days, 'day');
  if (Math.abs(days) < 30) return relativeFormat.format(Math.round(days / 7), 'week');
  if (Math.abs(days) < 365) return relativeFormat.format(Math.round(days / 30), 'month');
  return relativeFormat.format(Math.round(days / 365), 'year');
}

/** « à l'instant », « il y a 12 minutes », « il y a 3 heures », puis en jours. */
export function formatSince(value: string, now: Date = new Date()): string {
  const minutes = Math.floor((now.getTime() - parseDate(value).getTime()) / 60_000);
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return relativeFormat.format(-minutes, 'minute');
  if (minutes < 24 * 60) return relativeFormat.format(-Math.floor(minutes / 60), 'hour');
  return formatRelativeDay(value, now);
}

/** Date du jour au format `YYYY-MM-DD` (valeur des champs `<input type="date">`). */
export function todayValue(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Ajoute des jours à une date `YYYY-MM-DD`. */
export function addDaysValue(value: string, days: number): string {
  const date = parseDate(value);
  date.setDate(date.getDate() + days);
  return todayValue(date);
}

/** Premier mot d'un nom complet, pour saluer la personne par son prénom. */
export function firstNameOf(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] ?? displayName;
}
