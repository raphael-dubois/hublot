/**
 * Un CV complète le profil sans rien remplacer : ce que la personne a saisi
 * gagne toujours, et rien n'est ajouté en double.
 */
import { describe, expect, it } from 'vitest';
import type { Experience, ProfileDraft } from '../../api/types';
import { describeAdditions, isEmptyDraft, mergeCv } from './cvMerge';
import { onboardingSchema, type OnboardingValues, PROFILE_LIMITS } from './schema';

const blank: OnboardingValues = {
  display_name: 'Alex Martin',
  situation: 'job_seeking',
  contract_types: [],
  target_role: '',
  experience_level: '',
  location: '',
  interview_language: 'fr',
  current_job: { title: '', company: '', since: '' },
  experiences: [],
  education: [],
  skills: [],
  summary: '',
};

const nothing: ProfileDraft = {
  target_role: null,
  experience_level: null,
  location: null,
  skills: [],
  experiences: [],
  education: [],
  summary: null,
  current_job: null,
};

function job(patch: Partial<Experience>): Experience {
  return {
    title: 'Vendeuse',
    company: 'Nordlys',
    start_date: '2021-03',
    end_date: '2022-06',
    description: null,
    ...patch,
  };
}

const cv: ProfileDraft = {
  target_role: 'Responsable de rayon',
  experience_level: 'intermediate',
  location: 'Nantes',
  skills: ['Gestion des stocks', 'Anglais'],
  experiences: [job({}), job({ title: 'Bénévole', company: null, start_date: null })],
  education: [{ degree: 'BTS Management commercial', school: null, start_year: 2018, year: 2020 }],
  summary: 'Dix ans de commerce de proximité.',
  current_job: { title: 'Vendeuse', company: 'Nordlys', since: null },
};

/** Ce que la personne aurait saisi à la main pour cette expérience. */
function typed(patch: Partial<OnboardingValues['experiences'][number]>) {
  const typedByHand = { title: 'Vendeuse', company: 'Nordlys', start_date: '2021-03' };
  return { ...typedByHand, ongoing: false, end_date: '2022-06', description: '', ...patch };
}

describe('mergeCv', () => {
  it('fills an empty profile, which the form then accepts as it is', () => {
    const { values, added } = mergeCv(blank, cv);
    expect(added).toEqual({ experiences: 2, education: 1, skills: 2, fields: 4 });
    expect(values).toMatchObject({
      target_role: 'Responsable de rayon',
      experience_level: 'intermediate',
      location: 'Nantes',
      summary: 'Dix ans de commerce de proximité.',
      skills: ['Gestion des stocks', 'Anglais'],
    });
    // Sans entreprise ni date de début : le CV ne les donne pas toujours.
    expect(values.experiences[1]).toMatchObject({ title: 'Bénévole', company: '', start_date: '' });
    expect(onboardingSchema.safeParse(values).success).toBe(true);
    expect(onboardingSchema.safeParse({ ...values, situation: 'employed' }).success).toBe(true);
  });

  it('never replaces what the person typed', () => {
    const mine = { ...blank, target_role: 'Fleuriste', summary: 'À moi.', skills: ['Bouquets'] };
    const { values, added } = mergeCv(mine, cv);
    expect(values.target_role).toBe('Fleuriste');
    expect(values.summary).toBe('À moi.');
    expect(values.skills).toEqual(['Bouquets', 'Gestion des stocks', 'Anglais']);
    expect(added.fields).toBe(2);
  });

  it('adds nothing when the same CV is imported twice', () => {
    const once = mergeCv(blank, cv).values;
    const { values, added } = mergeCv(once, cv);
    expect(values).toEqual(once);
    expect(describeAdditions(added)).toBeNull();
  });

  it('recognises an experience written another way, but keeps distinct ones', () => {
    const countAfter = (mine: Parameters<typeof typed>[0], found: Partial<Experience>) =>
      mergeCv({ ...blank, experiences: [typed(mine)] }, { ...nothing, experiences: [job(found)] })
        .values.experiences.length;
    expect(countAfter({}, { title: 'Conseillère de vente' })).toBe(1);
    expect(countAfter({ title: 'VENDEUSE ', start_date: '' }, {})).toBe(1);
    // Un second contrat dans la même entreprise.
    expect(countAfter({}, { start_date: '2023-01', end_date: null })).toBe(2);
    // Deux activités sans entreprise commencées le même mois.
    expect(countAfter({ company: '' }, { company: null, title: 'Bénévole' })).toBe(2);
  });

  it('recognises a degree by its last year, or by its first when one has no end', () => {
    const studies = (start_year: string, year: string) => ({
      ...blank,
      education: [{ degree: 'BTS management commercial', school: '', start_year, year }],
    });
    const countAfter = (start_year: string, year: string) =>
      mergeCv(studies(start_year, year), cv).values.education.length;
    // Le CV dit 2018 à 2020.
    expect(countAfter('', '2020')).toBe(1);
    expect(countAfter('2019', '2020')).toBe(1);
    expect(countAfter('2018', '')).toBe(1);
    expect(countAfter('', '')).toBe(1);
    expect(countAfter('', '2021')).toBe(2);
    expect(countAfter('2015', '')).toBe(2);
  });

  it('keeps C, C++ and C# apart, and ignores accents and capitals', () => {
    const mine = { ...blank, skills: ['C', 'comptabilité'] };
    const found = { ...nothing, skills: ['C++', 'C#', 'Comptabilite', 'c'] };
    expect(mergeCv(mine, found).values.skills).toEqual(['C', 'comptabilité', 'C++', 'C#']);
  });

  it('drops the lines added by hand and left empty', () => {
    const untouched = typed({ title: '', company: '', start_date: '', end_date: '' });
    const mine = {
      ...blank,
      experiences: [untouched],
      education: [{ degree: '', school: '', start_year: '', year: '' }],
    };
    const { values, added } = mergeCv(mine, cv);
    expect(values.experiences.map((e) => e.title)).toEqual(['Vendeuse', 'Bénévole']);
    expect(values.education).toHaveLength(1);
    expect(added.experiences).toBe(2);
  });

  it('stays within the limits of the profile', () => {
    const skills = Array.from({ length: 49 }, (_, i) => `Outil ${i}`);
    const { values, added } = mergeCv({ ...blank, skills }, cv);
    expect(values.skills).toHaveLength(PROFILE_LIMITS.maxItems);
    expect(added.skills).toBe(1);
  });

  it('counts the current job only when the form shows it', () => {
    const employed = mergeCv({ ...blank, situation: 'employed' }, cv);
    expect(employed.added.fields).toBe(5);
    expect(employed.values.current_job).toEqual({
      title: 'Vendeuse',
      company: 'Nordlys',
      since: '',
    });
    expect(mergeCv(blank, cv).values.current_job.title).toBe('Vendeuse');
  });
});

describe('describeAdditions', () => {
  const none = { experiences: 0, education: 0, skills: 0, fields: 0 };

  it('says in one sentence what was added', () => {
    expect(describeAdditions({ experiences: 3, education: 1, skills: 8, fields: 2 })).toBe(
      '3 expériences, 1 formation, 8 compétences et 2 autres informations ajoutées.',
    );
    expect(describeAdditions({ ...none, skills: 1 })).toBe('1 compétence ajoutée.');
    expect(describeAdditions({ ...none, fields: 2 })).toBe('2 informations ajoutées.');
    expect(describeAdditions(none)).toBeNull();
  });
});

describe('isEmptyDraft', () => {
  it('recognises a file that is not a CV', () => {
    expect(isEmptyDraft(nothing)).toBe(true);
    expect(isEmptyDraft({ ...nothing, location: 'Nantes' })).toBe(false);
    expect(isEmptyDraft({ ...nothing, skills: ['Anglais'] })).toBe(false);
  });
});
