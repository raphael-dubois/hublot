import { describe, expect, it } from 'vitest';
import { createSpeechEnvelope, followLevel } from './voice';

describe('followLevel', () => {
  it('rises quickly and falls slowly', () => {
    const up = followLevel(0, 1, 0.05);
    const down = 1 - followLevel(1, 0, 0.05);
    expect(up).toBeGreaterThan(down);
  });

  it('stays between 0 and 1 whatever it is given', () => {
    expect(followLevel(0.5, 5, 1)).toBeLessThanOrEqual(1);
    expect(followLevel(0.5, -3, 1)).toBeGreaterThanOrEqual(0);
    expect(followLevel(0.5, Number.NaN, 0.1)).toBeGreaterThanOrEqual(0);
    expect(followLevel(0.3, 1, 0)).toBe(0.3);
  });
});

describe('createSpeechEnvelope', () => {
  const samples = (seed: number) => {
    const envelope = createSpeechEnvelope(seed);
    return Array.from({ length: 1500 }, (_, i) => envelope(i / 50));
  };

  it('is deterministic for a given seed', () => {
    expect(samples(3)).toEqual(samples(3));
    expect(samples(3)).not.toEqual(samples(4));
  });

  it('alternates syllables and silences, between 0 and 1', () => {
    const values = samples(7);
    for (const value of values) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(1);
    }
    const silent = values.filter((value) => value < 0.02).length / values.length;
    expect(silent).toBeGreaterThan(0.1);
    expect(silent).toBeLessThan(0.6);
    expect(Math.max(...values)).toBeGreaterThan(0.6);
  });
});
