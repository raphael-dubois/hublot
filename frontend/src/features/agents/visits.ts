/** Les visites d'un agent, en mots. */
import type { AgentVisit } from '../../api/types';
import { daysFromToday, formatShortDay } from '../../lib/dates';

const timeFormat = new Intl.DateTimeFormat('fr-FR', { hour: 'numeric', minute: '2-digit' });
const dayFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' });

/** « 7 h 02 ». */
function formatTime(value: string): string {
  const parts = timeFormat.formatToParts(new Date(value));
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${Number(part('hour'))} h ${part('minute')}`;
}

/** « Aujourd'hui, 7 h 02 », « Hier, 19 h 04 », « jeu. 3 déc., 8 h 12 ». */
export function visitTime({ started_at }: AgentVisit, now?: Date): string {
  const days = daysFromToday(started_at, now);
  const day = days === 0 ? "Aujourd'hui" : days === -1 ? 'Hier' : formatShortDay(started_at);
  return `${day}, ${formatTime(started_at)}`;
}

/** « aujourd'hui à 7 h 02 », « hier à 19 h 04 », « le 3 décembre à 8 h 12 » : dans une phrase. */
export function momentText(value: string, now?: Date): string {
  const days = daysFromToday(value, now);
  const date = `le ${dayFormat.format(new Date(value))}`;
  const day = days === 0 ? "aujourd'hui" : days === -1 ? 'hier' : date;
  return `${day} à ${formatTime(value)}`;
}

/** « 14 offres lues, 2 mots laissés ». */
export function visitSummary({ offers, words }: AgentVisit): string {
  const read =
    offers === 0 ? 'Aucune offre ouverte' : offers === 1 ? '1 offre lue' : `${offers} offres lues`;
  if (words === 0) return read;
  return `${read}, ${words === 1 ? '1 mot laissé' : `${words} mots laissés`}`;
}
