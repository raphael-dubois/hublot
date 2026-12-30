/** Les visites d'un agent, en mots. */
import type { AgentVisit } from '../../api/types';
import { daysFromToday, formatShortDay } from '../../lib/dates';

const timeFormat = new Intl.DateTimeFormat('fr-FR', { hour: 'numeric', minute: '2-digit' });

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

/** « 14 offres lues ». */
export function visitSummary({ offers }: AgentVisit): string {
  if (offers === 0) return 'Aucune offre ouverte';
  return offers === 1 ? '1 offre lue' : `${offers} offres lues`;
}
