/**
 * Ce que Hublot dit pour chaque priorité : une phrase, sa raison, et le bouton
 * qui mène là où elle se fait. Fonctions pures, pour garder l'écran court.
 */
import type { MockKind, Priority, RealInterview, RealInterviewKind } from '../../api/types';
import { formatRelativeDay } from '../../lib/dates';
import { realInterviewKindInSentence } from '../../lib/labels';
import { frenchSpacing } from '../../lib/typography';
import { messagesPath, messageTexts } from '../applications/messages/messageRules';
import { skillPath } from '../skills/skillText';

export interface PriorityText {
  sentence: string;
  reason: string;
  button: string;
  to: string;
}

export function priorityText(priority: Priority): PriorityText | null {
  const {
    kind,
    application,
    real_interview: interview,
    skill,
    date,
    new_offers: offers,
  } = priority;
  const when = date ? formatRelativeDay(date) : '';
  switch (kind) {
    case 'interview_prep':
      return (
        interview && {
          sentence: `Préparez votre entretien chez ${interview.company}.`,
          reason: `${roundOf(interview)}, ${when}`,
          button: "M'entraîner",
          to: prepPath(interview.kind, application?.id),
        }
      );
    case 'thank_you':
      return (
        interview &&
        application && {
          sentence: `Remerciez ${interview.company} pour l'entretien.`,
          reason: `${roundOf(interview)}, ${when}`,
          button: messageTexts.thank_you.write,
          to: messagesPath(application.id),
        }
      );
    case 'follow_up':
      return (
        application && {
          sentence: `Relancez ${application.company}.`,
          reason: `${application.job_title}, relance prévue ${when}`,
          button: messageTexts.follow_up.write,
          to: messagesPath(application.id),
        }
      );
    case 'apply':
      return (
        application && {
          sentence: `Postulez chez ${application.company}.`,
          reason: `${application.job_title}, très compatible avec votre profil`,
          button: 'Ouvrir la candidature',
          to: `/app/applications/${application.id}`,
        }
      );
    case 'skill':
      return (
        skill && {
          sentence: frenchSpacing(
            skill.status === 'learning'
              ? `Reprenez une compétence : ${skill.name}.`
              : `Développez une compétence : ${skill.name}.`,
          ),
          reason: [skill.status === 'learning' && 'En cours', askedBy(skill.offers)]
            .filter(Boolean)
            .join(', '),
          button: 'Ouvrir la fiche',
          to: skillPath(skill.key),
        }
      );
    case 'offers':
      return offers
        ? {
            sentence:
              offers === 1
                ? 'Une nouvelle offre vous attend.'
                : `${offers} nouvelles offres vous attendent.`,
            reason: 'Depuis votre dernière visite',
            button: 'Lire les offres',
            to: '/app/offers',
          }
        : null;
    case 'profile':
      return {
        sentence: 'Ajoutez vos compétences à votre profil.',
        reason: 'Hublot AI les compare à chaque annonce',
        button: 'Compléter mon profil',
        to: '/app/settings?section=profile',
      };
  }
}

/** « 2ᵉ tour, technique ». */
export function roundOf({
  round_number: round,
  kind,
}: Pick<RealInterview, 'round_number' | 'kind'>): string {
  return `${round === 1 ? '1er' : `${round}ᵉ`} tour, ${realInterviewKindInSentence[kind]}`;
}

/** Simulation la plus proche d'un entretien réel. */
const SIMULATION: Record<RealInterviewKind, MockKind> = {
  hr: 'hr',
  technical: 'technical',
  manager: 'mixed',
  case_study: 'mixed',
  other: 'mixed',
};

/** Ouvre la préparation d'une simulation, déjà réglée pour cet entretien. */
export function prepPath(kind: RealInterviewKind, applicationId?: string | null): string {
  const application = applicationId ? `&application=${applicationId}` : '';
  return `/app/interviews?kind=${SIMULATION[kind]}${application}`;
}

function askedBy(offers: number): string {
  if (offers === 0) return '';
  return offers === 1 ? 'une annonce la demande' : `${offers} annonces la demandent`;
}
