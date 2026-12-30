/**
 * Règles des messages prêts à envoyer : lequel a du sens maintenant, et comment
 * passer un texte à la messagerie.
 */
import type { MessageText } from '../../../api/messages';
import type {
  Application,
  ApplicationMessage,
  MessageKind,
  RealInterview,
} from '../../../api/types';
import { addDaysValue, daysFromToday, formatRelativeDay, parseDate } from '../../../lib/dates';

/** Adresse de la section « Messages » d'une candidature. */
export function messagesPath(applicationId: string): string {
  return `/app/applications/${applicationId}?section=messages`;
}

/** Un remerciement arrive dans la semaine ; après, il surprend. */
const THANK_YOU_DAYS = 7;
/** Une relance écrite un peu en avance compte pour la date prévue. */
const EARLY_DAYS = 2;

export interface NextMessage {
  kind: MessageKind;
  /** Pourquoi maintenant, en une phrase. */
  reason: string;
}

/**
 * Le message qui a du sens maintenant, ou `null`. Il cesse de l'être dès qu'il est
 * écrit. `interviews` va du plus récent au plus ancien, comme dans l'API.
 */
export function nextMessage(
  { status, follow_up_at }: Pick<Application, 'status' | 'follow_up_at'>,
  interviews: Pick<RealInterview, 'date'>[],
  messages: Pick<ApplicationMessage, 'kind' | 'created_at'>[],
  now: Date = new Date(),
): NextMessage | null {
  const writtenSince = (kind: MessageKind, day: string) =>
    messages.some((m) => m.kind === kind && parseDate(m.created_at) >= parseDate(day));

  const met = interviews.find(({ date }) => daysFromToday(date, now) <= 0);
  if (
    met &&
    daysFromToday(met.date, now) >= -THANK_YOU_DAYS &&
    status !== 'rejected' &&
    status !== 'accepted' &&
    !writtenSince('thank_you', met.date)
  ) {
    const when = formatRelativeDay(met.date, now);
    return { kind: 'thank_you', reason: `Entretien ${when} : pensez à remercier.` };
  }
  if (
    status === 'applied' &&
    follow_up_at &&
    daysFromToday(follow_up_at, now) <= 0 &&
    !writtenSince('follow_up', addDaysValue(follow_up_at, -EARLY_DAYS))
  ) {
    const when = formatRelativeDay(follow_up_at, now);
    return { kind: 'follow_up', reason: `Relance prévue ${when} : c'est le moment d'écrire.` };
  }
  if (status === 'wishlist' && !messages.some((m) => m.kind === 'cover_letter')) {
    return { kind: 'cover_letter', reason: 'Candidature à envoyer : commencez par la lettre.' };
  }
  return null;
}

/**
 * Longueur d'adresse que tous les navigateurs acceptent. Chrome sous Windows
 * s'arrête à 2 048 caractères : au-delà, le clic ne fait rien, sans un mot. Un
 * « é » en compte six une fois encodé : une lettre entière ne passe jamais.
 */
const MAILTO_MAX = 2000;

/**
 * Lien qui ouvre la messagerie avec ce message. S'il est trop long, le lien ne
 * porte que l'objet (`complete: false`) et le corps est à coller.
 */
export function mailtoLink({ subject, body }: MessageText): { href: string; complete: boolean } {
  // `URLSearchParams` écrirait des « + » à la place des espaces, et les
  // messageries les afficheraient. Un saut de ligne s'écrit CR LF (RFC 6068).
  const encode = (text: string) => encodeURIComponent(text.replace(/\r?\n/g, '\r\n'));
  const short = `mailto:?subject=${encode(subject)}`;
  const full = `${short}&body=${encode(body)}`;
  return full.length <= MAILTO_MAX
    ? { href: full, complete: true }
    : { href: short, complete: false };
}

/** Ce que disent les boutons, et Hublot pendant qu'il écrit. */
export const messageTexts: Record<MessageKind, { write: string; open: string; writing: string }> = {
  cover_letter: {
    write: 'Écrire ma lettre',
    open: 'Ouvrir ma lettre',
    writing: 'Hublot AI écrit votre lettre…',
  },
  follow_up: {
    write: 'Écrire ma relance',
    open: 'Ouvrir ma relance',
    writing: 'Hublot AI écrit votre relance…',
  },
  thank_you: {
    write: 'Écrire mon remerciement',
    open: 'Ouvrir mon remerciement',
    writing: 'Hublot AI écrit votre remerciement…',
  },
};
