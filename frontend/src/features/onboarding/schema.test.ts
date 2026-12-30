/**
 * Modèle du formulaire du profil : mêmes limites que l'API (un profil
 * accepté ici n'est jamais refusé par le serveur) et relecture d'un profil
 * dont les sous-champs facultatifs valent `null`.
 */
import { describe, expect, it } from 'vitest';
import type { Profile, User } from '../../api/types';
import { onboardingSchema, PROFILE_LIMITS, toFormValues, toProfileInput } from './schema';

const user: User = {
  id: '6f1c7a52-0000-4000-8000-000000000001',
  email: 'alex@example.com',
  display_name: 'Alex Martin',
  avatar_url: null,
  has_password: true,
  linkedin_connected: false,
  onboarding_completed: false,
  created_at: '2026-11-30T14:05:00Z',
};

const profile: Profile = {
  situation: 'employed',
  contract_types: ['cdi'],
  target_role: null,
  experience_level: null,
  location: null,
  skills: [],
  experiences: [
    { title: 'Développeur', company: null, start_date: null, end_date: null, description: null },
  ],
  education: [{ degree: 'Master', school: null, start_year: null, year: null }],
  summary: null,
  current_job: { title: 'Développeur', company: null, since: null },
  interview_language: 'fr',
  updated_at: '2026-11-30T14:05:00Z',
};

/** Valeurs valides (aucune expérience ni formation), modifiées par `patch`. */
function valuesWith(patch: Partial<ReturnType<typeof toFormValues>>) {
  const empty = { ...profile, situation: 'job_seeking' as const, experiences: [], education: [] };
  return { ...toFormValues(empty, user), ...patch };
}

function withoutDate({ updated_at: _date, ...input }: Profile) {
  return input;
}

function issues(values: unknown): string[] {
  const result = onboardingSchema.safeParse(values);
  return result.success ? [] : result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
}

describe('toFormValues', () => {
  it('turns the null sub-fields sent by the API into empty fields', () => {
    const values = toFormValues(profile, user);
    expect(values.experiences[0]).toMatchObject({
      title: 'Développeur',
      company: '',
      start_date: '',
      ongoing: true,
      end_date: '',
      description: '',
    });
    expect(values.education[0]).toEqual({
      degree: 'Master',
      school: '',
      start_year: '',
      year: '',
    });
    expect(values.current_job).toEqual({ title: 'Développeur', company: '', since: '' });
  });
});

describe('onboardingSchema', () => {
  it('accepts a year between 1950 and 2100, or none', () => {
    const base = { degree: 'Master', school: 'Université de Lyon', start_year: '' };
    expect(issues(valuesWith({ education: [{ ...base, year: '2026' }] }))).toEqual([]);
    expect(issues(valuesWith({ education: [{ ...base, year: '' }] }))).toEqual([]);
    expect(issues(valuesWith({ education: [{ ...base, year: '1949' }] }))).toEqual([
      'education.0.year: Année entre 1950 et 2100.',
    ]);
    expect(issues(valuesWith({ education: [{ ...base, year: '2101' }] }))).toHaveLength(1);
  });

  it('accepts studies with a start, an end, both or neither, in the right order', () => {
    const studies = (start_year: string, year: string) =>
      issues(valuesWith({ education: [{ degree: 'Licence', school: '', start_year, year }] }));
    expect(studies('2021', '2024')).toEqual([]);
    expect(studies('2024', '2024')).toEqual([]);
    expect(studies('2024', '')).toEqual([]);
    expect(studies('', '2024')).toEqual([]);
    expect(studies('', '')).toEqual([]);
    expect(studies('1949', '2024')).toEqual(['education.0.start_year: Année entre 1950 et 2100.']);
    expect(studies('2025', '2024')).toEqual([
      "education.0.year: L'année de fin ne peut pas précéder l'année de début.",
    ]);
  });

  it('limits titles, companies, degrees and schools to 200 characters', () => {
    const long = 'x'.repeat(PROFILE_LIMITS.shortText + 1);
    const experience = {
      title: long,
      company: 'Acme',
      start_date: '2025-03',
      ongoing: true,
      end_date: '',
      description: '',
    };
    expect(issues(valuesWith({ experiences: [experience] }))).toEqual([
      'experiences.0.title: 200 caractères au maximum.',
    ]);
    expect(
      issues(
        valuesWith({ education: [{ degree: 'Master', school: long, start_year: '', year: '' }] }),
      ),
    ).toEqual(['education.0.school: 200 caractères au maximum.']);
  });

  it('asks only for what the API needs', () => {
    const untold = { company: '', start_date: '', end_date: '', description: '' };
    const experience = { title: 'Bénévole', ongoing: true, ...untold };
    expect(issues(valuesWith({ experiences: [experience] }))).toEqual([]);
    expect(issues(valuesWith({ experiences: [{ ...experience, ongoing: false }] }))).toEqual([
      'experiences.0.end_date: Indiquez le mois de fin, ou cochez « En cours ».',
    ]);
    const degree = { degree: 'Bac', school: '', start_year: '', year: '' };
    expect(issues(valuesWith({ education: [degree] }))).toEqual([]);
    const job = { title: 'Fleuriste', company: '', since: '' };
    expect(issues(valuesWith({ situation: 'employed', current_job: job }))).toEqual([]);
    expect(
      issues(valuesWith({ situation: 'employed', current_job: { ...job, title: '' } })),
    ).toEqual(['current_job.title: Indiquez votre poste actuel.']);
  });

  it('sends the cleaned profile to the API', () => {
    const input = toProfileInput(
      valuesWith({
        education: [
          { degree: ' Master ', school: ' Lyon ', start_year: '2024', year: '2026' },
          { degree: 'Licence', school: '', start_year: '', year: '2024' },
        ],
      }),
    );
    expect(input.education).toEqual([
      { degree: 'Master', school: 'Lyon', start_year: 2024, year: 2026 },
      { degree: 'Licence', school: null, start_year: null, year: 2024 },
    ]);
    // Un profil sans entreprise ni date de début, relu puis renvoyé tel quel.
    expect(toProfileInput(toFormValues(profile, user))).toEqual(withoutDate(profile));
  });
});
