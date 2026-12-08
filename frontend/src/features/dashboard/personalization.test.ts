/**
 * Tests des phrases personnalisées du tableau de bord.
 */
import { describe, expect, it } from 'vitest';
import type { Profile } from '../../api/types';
import { capSentence, greeting, trendSentence } from './personalization';

const base: Profile = {
  situation: 'job_seeking',
  contract_types: ['cdi', 'apprenticeship'],
  target_role: 'Développeur backend',
  experience_level: 'junior',
  location: 'Lyon',
  skills: [],
  experiences: [],
  education: [],
  summary: null,
  current_job: null,
  interview_language: 'fr',
  updated_at: '2026-11-30T14:05:00Z',
};

describe('personalization', () => {
  it('writes the cap as a sentence', () => {
    expect(capSentence(base)).toBe(
      'Votre cap : développeur backend en CDI ou en alternance, Lyon.',
    );
  });

  it('keeps acronyms and mixed-case words intact', () => {
    expect(
      capSentence({ ...base, target_role: 'RH généraliste', contract_types: [], location: null }),
    ).toBe('Votre cap : RH généraliste.');
    expect(
      capSentence({ ...base, target_role: 'DevOps', contract_types: [], location: null }),
    ).toBe('Votre cap : DevOps.');
  });

  it('describes the current job for employed people', () => {
    expect(
      capSentence({
        ...base,
        situation: 'employed',
        current_job: { title: 'Développeuse', company: 'Acme', since: '2025-03' },
      }),
    ).toBe('Vous êtes développeuse chez Acme depuis mars 2025.');
  });

  it('skips the company and the start month when the API sends null', () => {
    expect(
      capSentence({
        ...base,
        situation: 'employed',
        current_job: { title: 'Développeuse', company: null, since: null },
      }),
    ).toBe('Vous êtes développeuse.');
    expect(
      capSentence({
        ...base,
        situation: 'employed',
        current_job: { title: 'Développeuse', company: 'Acme', since: null },
      }),
    ).toBe('Vous êtes développeuse chez Acme.');
  });

  it('returns null without a target role', () => {
    expect(capSentence({ ...base, target_role: null })).toBeNull();
  });

  it('greets according to the time of day', () => {
    expect(greeting(new Date(2026, 10, 30, 9))).toBe('Bonjour');
    expect(greeting(new Date(2026, 10, 30, 19))).toBe('Bonsoir');
  });

  it('phrases the trend', () => {
    expect(trendSentence(8)).toMatch(/gagnent 8 points/);
    expect(trendSentence(-1)).toMatch(/perdent 1 point :/);
    expect(trendSentence(null)).toBeNull();
  });
});
