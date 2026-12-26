/**
 * Priorités du jour et bilan de la recherche du backend simulé (contrat, section
 * 4.10). Les règles des priorités sont celles du backend (`hublot-core`,
 * `domain/priority.rs`) ; celles du bilan sont dans `mocks/searchReview.ts`.
 */
import { http, type HttpHandler } from 'msw';
import type {
  Application,
  MessageKind,
  Priority,
  PriorityKind,
  RealInterview,
  Skill,
} from '../../api/types';
import { db, defaultProfile } from '../db';
import { reviewOf } from '../searchReview';
import { addDays, todayIso } from '../time';
import { authed, json } from '../toolkit';
import { newOffersOf } from './jobSearch';
import { skillsOf } from './skills';

const MAX_PRIORITIES = 3;
const PREP_DAYS = 7;
const THANKS_DAYS = 3;
const REMINDER_DAYS = 3;
const STALE_DAYS = 30;
const EARLY_DAYS = 2;
const HIGH_SCORE = 70;
const MIN_OFFERS = 2;

const DAY_MS = 86_400_000;

/** Jours entiers d'une date à l'autre (négatif si `to` est avant `from`). */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / DAY_MS);
}

function priority(kind: PriorityKind, subject: Partial<Priority> = {}): Priority {
  return {
    kind,
    application: null,
    real_interview: null,
    skill: null,
    date: null,
    new_offers: null,
    ...subject,
  };
}

/** Choisit et classe les actions du jour. */
function prioritiesOf(userId: string, today: string): Priority[] {
  const s = db();
  const applications = s.applications.filter((a) => a.user_id === userId);
  const profile = s.profiles[userId] ?? defaultProfile();
  const cited = ({ id, company, job_title }: Application) => ({ id, company, job_title });

  // Entretiens qui attendent leur réponse, dans l'ordre des dates.
  const pending = s.realInterviews
    .filter((i) => i.user_id === userId && i.outcome === 'pending')
    .map((interview) => ({
      interview,
      application: applications.find((a) => a.id === interview.application_id),
      inDays: daysBetween(today, interview.date),
    }))
    .filter(
      ({ application, inDays }) => application?.status !== 'rejected' && inDays >= -THANKS_DAYS,
    )
    .sort((a, b) => a.inDays - b.inDays);
  const aboutInterview =
    (kind: PriorityKind) =>
    ({ interview, application }: (typeof pending)[0]) =>
      priority(kind, {
        application: application ? cited(application) : null,
        real_interview: {
          id: interview.id,
          company: interview.company,
          kind: interview.kind,
          round_number: interview.round_number,
        },
        date: interview.date,
      });
  const practiced = ({ application_id, created_at }: RealInterview) =>
    s.mockInterviews.some(
      ({ user_id, interview }) =>
        user_id === userId &&
        interview.status === 'completed' &&
        (interview.ended_at ?? '') >= created_at &&
        (application_id === null || interview.application_id === application_id),
    );

  /** Vrai si un message de ce type est écrit depuis ce jour : l'action est faite. */
  const written = (kind: MessageKind, applicationId: string, day: string) =>
    (s.messages ?? []).some(
      (message) =>
        message.application_id === applicationId &&
        message.kind === kind &&
        daysBetween(day, message.created_at) >= 0,
    );

  // Une simulation prépare tous les tours d'une candidature : le plus proche suffit.
  const preps = pending
    .filter(({ inDays, interview }) => inDays >= 0 && inDays <= PREP_DAYS && !practiced(interview))
    .filter(
      ({ application }, i, week) =>
        !application || week.findIndex((other) => other.application === application) === i,
    )
    .map(aboutInterview('interview_prep'));
  const thanks = pending
    .filter(
      ({ inDays, interview, application }) =>
        inDays < 0 && application && !written('thank_you', application.id, interview.date),
    )
    .map(aboutInterview('thank_you'));

  const followUps = applications
    .filter(
      ({ id, status, follow_up_at: day }) =>
        status === 'applied' && day && !written('follow_up', id, addDays(day, -EARLY_DAYS)),
    )
    .filter((a) => !pending.some(({ application }) => application?.id === a.id))
    .map((a) => priority('follow_up', { application: cited(a), date: a.follow_up_at }))
    .map((item) => ({ item, late: daysBetween(item.date ?? today, today) }))
    .filter(({ late }) => late >= 0 && late <= STALE_DAYS)
    .sort((a, b) => b.late - a.late)
    .map(({ item }) => item);

  // Une candidature compatible par jour, chacune son tour.
  const ready = applications.filter((a) => {
    const age = daysBetween(a.created_at, today);
    const score = a.match_analysis?.score ?? 0;
    return (
      a.status === 'wishlist' && score >= HIGH_SCORE && age >= REMINDER_DAYS && age <= STALE_DAYS
    );
  });
  const toSend = ready[(Date.parse(today) / DAY_MS) % ready.length];
  const newOffers = newOffersOf(userId);
  const skill = skillToWorkOn(skillsOf(userId), profile.skills.length > 0, today);

  const nextSteps = [
    ...(profile.skills.length === 0 && profile.situation !== 'employed'
      ? [priority('profile')]
      : []),
    ...(toSend ? [priority('apply', { application: cited(toSend) })] : []),
    ...(newOffers > 0 ? [priority('offers', { new_offers: newOffers })] : []),
    ...(skill
      ? [
          priority('skill', {
            skill: {
              key: skill.key,
              name: skill.name,
              status: skill.status,
              offers: skill.offers.total,
            },
          }),
        ]
      : []),
  ];
  const chosen = [...preps, ...thanks];
  const free = Math.max(1, MAX_PRIORITIES - chosen.length - nextSteps.length);
  return [...chosen, ...followUps.slice(0, free), ...nextSteps].slice(0, MAX_PRIORITIES);
}

function skillToWorkOn(skills: Skill[], hasProfileSkills: boolean, today: string) {
  const learning = skills.filter((skill) => skill.status === 'learning');
  if (learning.length > 0)
    return learning.find(({ updated_at, practice }) => {
      // Une étape cochée ou une simulation : la personne vient d'avancer.
      const last = [updated_at ?? '', practice?.last_at ?? ''].sort().at(-1);
      return last && daysBetween(last, today) >= REMINDER_DAYS;
    });
  if (!hasProfileSkills) return undefined;
  return skills.find((skill) => skill.status === 'to_learn' && skill.offers.total >= MIN_OFFERS);
}

export const insightHandlers: HttpHandler[] = [
  http.get(
    '/api/priorities',
    authed(({ user }) => json({ items: prioritiesOf(user.id, todayIso()) })),
  ),
  http.get(
    '/api/stats/search',
    authed(({ user }) => json(reviewOf(user.id))),
  ),
];
