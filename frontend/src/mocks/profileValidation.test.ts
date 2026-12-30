// @vitest-environment node
/**
 * Le backend simulé valide le profil comme le vrai (`hublot-core`,
 * `domain/profile.rs`) : mêmes limites, même message, et l'erreur d'un
 * élément de liste rattachée au champ de premier niveau (`education`).
 * C'est ce qui permet aux tests du front de voir les erreurs telles que
 * le serveur les renvoie.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, isApiError } from '../api/client';
import type { Profile, ProfileInput } from '../api/types';
import { loginAsDemo } from '../test/utils';

const base: ProfileInput = {
  situation: 'employed',
  contract_types: ['cdi'],
  target_role: null,
  experience_level: null,
  location: null,
  skills: [],
  experiences: [],
  education: [],
  summary: null,
  current_job: null,
  interview_language: 'fr',
};

beforeAll(() => {
  vi.stubGlobal('location', new URL('http://localhost/'));
});

beforeEach(async () => {
  await loginAsDemo();
});

async function rejection(input: ProfileInput): Promise<unknown> {
  return api.put<Profile>('/profile', input).then(
    () => null,
    (error: unknown) => error,
  );
}

describe('PUT /api/profile (simulated backend)', () => {
  it('reports an invalid year on the education list, as the API does', async () => {
    const error = await rejection({
      ...base,
      education: [{ degree: 'Master', school: 'Université de Lyon', start_year: null, year: 1949 }],
    });
    expect(isApiError(error, 'VALIDATION_ERROR')).toBe(true);
    expect(isApiError(error) && error.details).toEqual({
      education: "L'année doit être comprise entre 1950 et 2100.",
    });
  });

  it('refuses studies that end before they start, as the API does', async () => {
    const error = await rejection({
      ...base,
      education: [{ degree: 'Master', school: null, start_year: 2025, year: 2024 }],
    });
    expect(isApiError(error) && error.details).toEqual({
      education: "L'année de fin ne peut pas précéder l'année de début.",
    });
  });

  it('reports a too long title on the experiences list', async () => {
    const error = await rejection({
      ...base,
      experiences: [
        {
          title: 'x'.repeat(201),
          company: null,
          start_date: null,
          end_date: null,
          description: null,
        },
      ],
    });
    expect(isApiError(error) && error.details).toEqual({ experiences: 'Ce texte est trop long.' });
  });

  it('stores empty optional sub-fields as null', async () => {
    const saved = await api.put<Profile>('/profile', {
      ...base,
      experiences: [
        { title: 'Développeur', company: ' ', start_date: null, end_date: null, description: '' },
      ],
      education: [{ degree: 'Master', school: '', start_year: null, year: null }],
      current_job: { title: 'Développeur', company: null, since: null },
    });
    expect(saved.experiences[0]).toEqual({
      title: 'Développeur',
      company: null,
      start_date: null,
      end_date: null,
      description: null,
    });
    expect(saved.education[0]).toEqual({
      degree: 'Master',
      school: null,
      start_year: null,
      year: null,
    });
    expect(saved.current_job).toEqual({ title: 'Développeur', company: null, since: null });
  });
});
