import { describe, expect, it } from 'vitest';
import { createPulseLevel } from './pulse';

describe('createPulseLevel', () => {
  it('starts silent, rises with a pulse, then falls back', () => {
    const level = createPulseLevel(0.2, 0.4);
    expect(level.value(0)).toBe(0);
    level.pulse(1);
    expect(level.value(1)).toBeCloseTo(0.4);
    expect(level.value(1.2)).toBeCloseTo(0.4 * Math.exp(-1));
    expect(level.value(3)).toBeLessThan(0.001);
  });

  it('adds close pulses, without going past 1', () => {
    const level = createPulseLevel(0.2, 0.45);
    level.pulse(0);
    level.pulse(0.01);
    expect(level.value(0.01)).toBeGreaterThan(0.85);
    for (let i = 0; i < 5; i += 1) level.pulse(0.02, 0.9);
    expect(level.value(0.02)).toBe(1);
  });
});
