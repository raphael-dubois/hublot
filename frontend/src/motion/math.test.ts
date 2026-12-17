import { describe, expect, it } from 'vitest';
import {
  bump,
  clamp,
  cubicBezier,
  easeInOutCubic,
  easeTide,
  lerp,
  progress,
  seededRandom,
  smoothstep,
} from './math';

describe('clamp', () => {
  it('keeps values between the bounds, 0 and 1 by default', () => {
    expect(clamp(-2)).toBe(0);
    expect(clamp(0.4)).toBe(0.4);
    expect(clamp(3)).toBe(1);
    expect(clamp(15, 10, 12)).toBe(12);
  });

  it('turns NaN into the lower bound', () => {
    expect(clamp(Number.NaN)).toBe(0);
  });
});

describe('interpolation', () => {
  it('lerps and smoothsteps', () => {
    expect(lerp(10, 20, 0.25)).toBe(12.5);
    expect(smoothstep(0, 1, -1)).toBe(0);
    expect(smoothstep(0, 1, 0.5)).toBe(0.5);
    expect(smoothstep(0, 1, 2)).toBe(1);
  });

  it('measures a bounded progress over a window', () => {
    expect(progress(0.5, 1, 2)).toBe(0);
    expect(progress(2, 1, 2)).toBe(0.5);
    expect(progress(9, 1, 2)).toBe(1);
  });

  it('bumps from 0 up to 1 and back', () => {
    expect(bump(0)).toBe(0);
    expect(bump(0.5)).toBeCloseTo(1);
    expect(bump(1)).toBe(0);
  });
});

describe('easing', () => {
  it('starts at 0, ends at 1 and never goes back', () => {
    for (const ease of [easeInOutCubic, easeTide, cubicBezier(0.4, 0, 0.2, 1)]) {
      expect(ease(0)).toBe(0);
      expect(ease(1)).toBe(1);
      let previous = 0;
      for (let t = 0.01; t <= 1; t += 0.01) {
        const value = ease(t);
        expect(value).toBeGreaterThanOrEqual(previous - 1e-9);
        previous = value;
      }
    }
  });

  it('follows the CSS cubic-bezier of --ease-tide (fast start, long settle)', () => {
    expect(easeTide(0.25)).toBeGreaterThan(0.6);
    expect(easeTide(0.5)).toBeGreaterThan(0.85);
    expect(cubicBezier(0, 0, 1, 1)(0.3)).toBeCloseTo(0.3, 4);
  });
});

describe('seededRandom', () => {
  it('is deterministic and stays in [0, 1)', () => {
    const a = seededRandom(42);
    const b = seededRandom(42);
    for (let i = 0; i < 100; i += 1) {
      const value = a();
      expect(value).toBe(b());
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});
