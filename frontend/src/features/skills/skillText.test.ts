/**
 * Les phrases du suivi : l'accord et le nombre changent avec les annonces.
 */
import { describe, expect, it } from 'vitest';
import type { Skill } from '../../api/types';
import { demandSentence, isOnlyMine, planProgress, shortDemand, statusOrigin } from './skillText';

function skill(fields: Partial<Skill> = {}): Skill {
  return {
    key: 'kubernetes',
    name: 'Kubernetes',
    status: 'to_learn',
    tracked: false,
    in_profile: false,
    offers: { total: 0, required: 0 },
    stories: 0,
    practice: null,
    plan: null,
    updated_at: null,
    ...fields,
  };
}

const asked = (total: number, required: number) => skill({ offers: { total, required } });

describe('demandSentence', () => {
  it.each([
    [asked(3, 2), 5, "3 de vos 5 annonces la demandent, 2 l'exigent."],
    [asked(3, 1), 5, "3 de vos 5 annonces la demandent, une l'exige."],
    [asked(3, 3), 5, "3 de vos 5 annonces l'exigent."],
    [asked(3, 0), 3, 'Toutes vos annonces la citent comme un plus.'],
    [asked(1, 1), 5, "Une de vos 5 annonces l'exige."],
    [asked(1, 0), 1, 'Votre annonce la cite comme un plus.'],
    [asked(0, 0), 5, "Vous l'avez ajoutée vous-même."],
    // Une annonce en train d'être relue n'est plus comptée parmi les lues.
    [asked(2, 2), 1, "Toutes vos annonces l'exigent."],
  ])('%#: %s', (value, analyzed, sentence) => {
    expect(demandSentence(value, analyzed)).toBe(sentence);
  });
});

describe('shortDemand', () => {
  it.each([
    [asked(3, 2), "3 annonces, 2 l'exigent"],
    [asked(2, 1), "2 annonces, une l'exige"],
    [asked(2, 2), "2 annonces l'exigent"],
    [asked(1, 1), "1 annonce l'exige"],
    [asked(1, 0), '1 annonce, un plus'],
    [asked(0, 0), 'Ajoutée par vous'],
  ])('%#: %s', (value, text) => {
    expect(shortDemand(value)).toBe(text);
  });
});

describe('the rest of the sheet', () => {
  it('counts the steps already done', () => {
    const step = (done: boolean) => ({ title: 'Lire', detail: '', done });
    const plan = { steps: [step(true), step(true), step(false)], generated_at: '' };
    expect(planProgress(skill({ plan }))).toBe('2 étapes sur 3');
    expect(planProgress(skill({ plan: { ...plan, steps: [step(true), step(false)] } }))).toBe(
      '1 étape sur 2',
    );
    expect(planProgress(skill())).toBeNull();
  });

  it('says where a status comes from', () => {
    expect(statusOrigin(skill({ tracked: true }))).toBe('Vous avez choisi ce statut.');
    expect(statusOrigin(skill({ status: 'acquired', stories: 2 }))).toBe(
      '2 réalisations la citent.',
    );
    expect(statusOrigin(skill({ status: 'acquired', in_profile: true }))).toBe(
      'Elle est dans votre profil.',
    );
  });

  it('knows a skill that only the person added', () => {
    expect(isOnlyMine(skill({ tracked: true }))).toBe(true);
    expect(isOnlyMine(skill({ tracked: true, offers: { total: 1, required: 0 } }))).toBe(false);
    expect(isOnlyMine(skill())).toBe(false);
  });
});
