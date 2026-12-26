/**
 * Ce que Hublot dit pour chaque priorité, et où mène son bouton.
 */
import { describe, expect, it } from 'vitest';
import type { Priority } from '../../api/types';
import { addDaysValue, todayValue } from '../../lib/dates';
import { priorityText } from './priorityText';

const nothing: Omit<Priority, 'kind'> = {
  application: null,
  real_interview: null,
  skill: null,
  date: null,
  new_offers: null,
};
const application = { id: 'a1', company: 'Brume Studio', job_title: 'Développeur API' };
const interview = { id: 'i1', company: 'Acme', kind: 'manager' as const, round_number: 1 };
const inDays = (days: number) => addDaysValue(todayValue(), days);

describe('priorityText', () => {
  it('names the interview, when it takes place, and opens a matching simulation', () => {
    const text = priorityText({
      ...nothing,
      kind: 'interview_prep',
      real_interview: interview,
      application,
      date: inDays(1),
    });
    expect(text).toMatchObject({
      sentence: 'Préparez votre entretien chez Acme.',
      reason: '1er tour, avec un manager, demain',
      to: '/app/interviews?kind=mixed&application=a1',
    });
    // Déclaré sans candidature : la préparation s'ouvre quand même.
    const alone = priorityText({
      ...nothing,
      kind: 'interview_prep',
      real_interview: { ...interview, kind: 'hr' },
      date: inDays(0),
    });
    expect(alone?.to).toBe('/app/interviews?kind=hr');
    expect(alone?.reason).toMatch(/aujourd’hui$/);
  });

  it('leads a message to where it is written, and an application to its page', () => {
    const messages = '/app/applications/a1?section=messages';
    expect(
      priorityText({
        ...nothing,
        kind: 'thank_you',
        real_interview: interview,
        application,
        date: inDays(-1),
      }),
    ).toMatchObject({
      sentence: "Remerciez Acme pour l'entretien.",
      button: 'Écrire mon remerciement',
      to: messages,
    });
    expect(
      priorityText({ ...nothing, kind: 'follow_up', application, date: inDays(-1) }),
    ).toMatchObject({
      sentence: 'Relancez Brume Studio.',
      reason: 'Développeur API, relance prévue hier',
      button: 'Écrire ma relance',
      to: messages,
    });
    expect(priorityText({ ...nothing, kind: 'apply', application })).toMatchObject({
      sentence: 'Postulez chez Brume Studio.',
      to: '/app/applications/a1',
    });
  });

  it('tells a skill to start from one already started', () => {
    const skill = { key: 'c-sharp', name: 'C#', status: 'to_learn' as const, offers: 3 };
    expect(priorityText({ ...nothing, kind: 'skill', skill })).toMatchObject({
      sentence: 'Développez une compétence\u00a0: C#.',
      reason: '3 annonces la demandent',
      to: '/app/skills?skill=c-sharp',
    });
    const reasons = [0, 1, 2].map(
      (offers) =>
        priorityText({ ...nothing, kind: 'skill', skill: { ...skill, status: 'learning', offers } })
          ?.reason,
    );
    expect(reasons).toEqual([
      'En cours',
      'En cours, une annonce la demande',
      'En cours, 2 annonces la demandent',
    ]);
  });

  it('opens the profile when it is empty', () => {
    expect(priorityText({ ...nothing, kind: 'profile' })?.to).toBe('/app/settings?section=profile');
  });

  it('counts the job offers that arrived', () => {
    const offers = (new_offers: number) => priorityText({ ...nothing, kind: 'offers', new_offers });
    expect(offers(3)).toMatchObject({
      sentence: '3 nouvelles offres vous attendent.',
      to: '/app/offers',
    });
    expect(offers(1)?.sentence).toBe('Une nouvelle offre vous attend.');
  });
});
