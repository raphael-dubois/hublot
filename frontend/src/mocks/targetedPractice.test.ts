/**
 * Entraînement ciblé du backend simulé. Mêmes exemples que les tests de
 * `hublot-core` : une règle se change des deux côtés.
 */
import { describe, expect, it } from 'vitest';
import { focusOf, focusQuestion, scoreSkills, uniqueSkills } from './targetedPractice';

const plan = (questions: number, skills: number) =>
  Array.from({ length: questions }, (_, index) => focusOf(index, skills));

describe('targeted practice', () => {
  it('gives most questions to the chosen skills, in turn', () => {
    expect(plan(3, 1)).toEqual([null, 0, 0]);
    expect(plan(6, 3)).toEqual([null, 0, 1, 2, null, 0]);
    expect(plan(12, 0).every((skill) => skill === null)).toBe(true);
    for (let questions = 3; questions <= 12; questions += 1)
      for (const skills of [1, 2, 3])
        expect(plan(questions, skills).filter((s) => s !== null).length * 2).toBeGreaterThan(
          questions,
        );
  });

  it('names the skill in its questions, without repeating one', () => {
    const focus = ['Kubernetes', 'Gestion de projet'];
    const questions = [1, 2, 3, 4, 5].map((index) => focusQuestion(focus, 'fr', index));
    expect(questions[3]).toBeNull();
    expect(questions.filter((q) => q?.includes('la compétence Kubernetes'))).toHaveLength(2);
    expect(questions.filter((q) => q?.includes('la compétence Gestion de projet'))).toHaveLength(2);
    expect(new Set(questions).size).toBe(5);
    expect(focusQuestion([], 'fr', 1)).toBeNull();
  });

  it('scores a skill on its own questions, and stays neutral without any', () => {
    const answers = [90, 80, 40].map((score, index) => ({ index, score }));
    const skills = scoreSkills(['Kubernetes', 'Rust', 'Anglais'], 'fr', answers);
    expect(skills.map(({ score }) => score)).toEqual([80, 40, 50]);
    expect(skills[0]?.comment).toContain('Vos exemples prouvent la compétence Kubernetes.');
    expect(skills[2]?.comment).toContain('note neutre de 50');
  });

  it('keeps one name per skill', () => {
    expect(uniqueSkills(['Kubernetes', 'K8s', 'Rust'])).toEqual(['Kubernetes', 'Rust']);
  });
});
