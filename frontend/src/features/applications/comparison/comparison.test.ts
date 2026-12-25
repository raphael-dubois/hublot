/** Ce qui sépare deux annonces : les règles, sans l'écran. */
import { describe, expect, it } from 'vitest';
import type { OfferSkill } from '../../../api/types';
import { sameText, splitSkills } from './comparison';

const skill = (key: string, importance: OfferSkill['importance'] = 'required'): OfferSkill => ({
  key,
  name: key,
  importance,
  covered: false,
});

describe('sameText', () => {
  it('ignores case, accents and spaces around', () => {
    expect(sameText('Orléans ', 'orleans')).toBe(true);
    expect(sameText('Lyon', 'Lyon 7e')).toBe(false);
  });

  it('treats a missing value as different from any text', () => {
    expect(sameText(null, null)).toBe(true);
    expect(sameText(null, 'Lyon')).toBe(false);
  });
});

describe('splitSkills', () => {
  it('separates what only one offer asks for from what both ask for', () => {
    const split = splitSkills([skill('rust'), skill('docker')], [skill('docker'), skill('go')]);
    expect(split.first.map(({ key }) => key)).toEqual(['rust']);
    expect(split.second.map(({ key }) => key)).toEqual(['go']);
    expect(split.both.map(({ key }) => key)).toEqual(['docker']);
  });

  it('keeps a shared skill as required when one of the offers requires it', () => {
    const plus = skill('docker', 'nice_to_have');
    expect(splitSkills([plus], [skill('docker')]).both[0]?.importance).toBe('required');
    expect(splitSkills([skill('docker')], [plus]).both[0]?.importance).toBe('required');
    expect(splitSkills([plus], [plus]).both[0]?.importance).toBe('nice_to_have');
  });
});
