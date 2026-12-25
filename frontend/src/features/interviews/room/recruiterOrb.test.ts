import { describe, expect, it } from 'vitest';
import type { MockKind } from '../../../api/types';
import { HOURS, hourForKind } from '../../../components/portholeHours';
import { getOrbVariant } from '../../../motion/orb/variants';
import { recruiterOrbFor, recruiterOrbStyle } from './recruiterOrb';
import { recruiterVoiceLevel } from './useRecruiterLevel';

const KINDS: MockKind[] = ['hr', 'technical', 'mixed', 'annual_review', 'salary_negotiation'];

describe('recruiterOrbFor', () => {
  it('gives every recruiter its own temperament and the sun of its hour', () => {
    const orbs = KINDS.map(recruiterOrbFor);
    expect(new Set(orbs.map((orb) => orb.variant)).size).toBe(KINDS.length);
    expect(new Set(orbs.map((orb) => orb.voiceSeed)).size).toBe(KINDS.length);
    for (const [i, orb] of orbs.entries()) {
      expect(orb.hour).toBe(hourForKind[KINDS[i] as MockKind]);
      expect(getOrbVariant(orb.variant).id).toBe(orb.variant);
      expect(orb.sun).toBe(HOURS[orb.hour].sun);
    }
  });

  it('keeps the same frame and water: only the sun is set', () => {
    expect(recruiterOrbStyle(recruiterOrbFor('technical'))).toEqual({
      '--orb-sun': HOURS.noon.sun,
    });
  });
});

describe('recruiterVoiceLevel', () => {
  const simulated = (seconds: number) => seconds / 10;

  it('reads the measured level of the backend audio', () => {
    const playback = { getLevel: () => 0.8, levelSource: 'measured' as const };
    expect(recruiterVoiceLevel(playback, simulated, 3)).toBe(0.8);
  });

  it('simulates a voice when the browser gives no signal', () => {
    const playback = { getLevel: () => 0.5, levelSource: 'estimated' as const };
    expect(recruiterVoiceLevel(playback, simulated, 3)).toBeCloseTo(0.3);
    expect(recruiterVoiceLevel(null, simulated, 3)).toBe(0);
  });
});
