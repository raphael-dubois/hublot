import { describe, expect, it } from 'vitest';
import { checkStroke, loopsStroke, orbitStroke, waveStroke } from './shapes';
import {
  STROKE_POINTS,
  lerpStroke,
  pointCount,
  resamplePolyline,
  strokeFrom,
  strokeLength,
  strokePaths,
  translateStroke,
  trimStroke,
} from './stroke';

const line = () => strokeFrom((u) => [-50 + 100 * u, 0]);

describe('strokes', () => {
  it('always have the same number of points, whatever the shape', () => {
    const shapes = [
      line(),
      waveStroke({ halfWidth: 60, amplitude: 10, cycles: 2, phase: 0 }),
      loopsStroke({ halfWidth: 60, loops: 3, size: 12, phase: 1 }),
      orbitStroke({ rx: 50, ry: 15, tilt: -0.3, rotation: 0 }),
      checkStroke(),
    ];
    for (const stroke of shapes) expect(pointCount(stroke)).toBe(STROKE_POINTS);
  });

  it('resamples a polyline into evenly spaced points', () => {
    const stroke = resamplePolyline(
      [
        [0, 0],
        [30, 0],
        [30, 10],
      ],
      5,
    );
    // Longueur 40 : un point tous les 10.
    expect(Array.from(stroke)).toEqual([0, 0, 1, 10, 0, 1, 20, 0, 1, 30, 0, 1, 30, 10, 1]);
  });

  it('interpolates point to point, and refuses strokes of different sizes', () => {
    const a = strokeFrom((u) => [u * 10, 0], 3);
    const b = strokeFrom((u) => [u * 10, 20], 3);
    expect(Array.from(lerpStroke(a, b, 0.5))).toEqual([0, 10, 1, 5, 10, 1, 10, 10, 1]);
    expect(() => lerpStroke(a, line(), 0.5)).toThrow(/differ in size/);
  });

  it('translates in place', () => {
    const stroke = strokeFrom((u) => [u, 0], 2);
    translateStroke(stroke, 5, -1);
    expect(Array.from(stroke)).toEqual([5, -1, 1, 6, -1, 1]);
  });
});

describe('trimStroke', () => {
  it('keeps everything, or nothing', () => {
    expect(trimStroke(line(), 0, 1)).toHaveLength(STROKE_POINTS * 3);
    expect(trimStroke(line(), 0.5, 0.5)).toEqual([]);
    expect(trimStroke(line(), 1, 1)).toEqual([]);
  });

  it('keeps the requested fraction of the length, whatever the order of the bounds', () => {
    const half = trimStroke(line(), 0.25, 0.75);
    expect(half[0]).toBeCloseTo(-25);
    expect(half.at(-3)).toBeCloseTo(25);
    expect(trimStroke(line(), 0.75, 0.25)).toEqual(half);
    expect(strokeLength(line())).toBeCloseTo(100);
  });
});

describe('strokePaths', () => {
  it('draws nothing for an empty reveal', () => {
    expect(strokePaths(line(), [0.4, 0.4])).toEqual({ front: '', back: '' });
  });

  it('puts the whole stroke in front by default', () => {
    const { front, back } = strokePaths(line());
    expect(front.startsWith('M-50 0C')).toBe(true);
    expect(back).toBe('');
  });

  it('sends the far half of an orbit behind the shape', () => {
    const { front, back } = strokePaths(orbitStroke({ rx: 50, ry: 15, tilt: 0, rotation: 0 }));
    expect(front).not.toBe('');
    expect(back).not.toBe('');
    // Moitié haute (y < 0) derrière, moitié basse devant.
    const ys = (d: string) =>
      Array.from(d.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)).map((m) => Number(m[2]));
    expect(Math.max(...ys(back))).toBeLessThanOrEqual(0.01);
    expect(Math.min(...ys(front))).toBeGreaterThanOrEqual(-0.01);
  });
});
