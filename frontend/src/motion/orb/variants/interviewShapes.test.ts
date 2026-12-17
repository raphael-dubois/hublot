import { describe, expect, it } from 'vitest';
import { STROKE_POINTS, pointCount, type Stroke } from '../../stroke';
import { helixStroke, ringStroke, standingWaveStroke } from './interviewShapes';

const xs = (stroke: Stroke) =>
  Array.from({ length: pointCount(stroke) }, (_, i) => stroke[i * 3] ?? 0);
const ys = (stroke: Stroke) =>
  Array.from({ length: pointCount(stroke) }, (_, i) => stroke[i * 3 + 1] ?? 0);
const zs = (stroke: Stroke) =>
  Array.from({ length: pointCount(stroke) }, (_, i) => stroke[i * 3 + 2] ?? 0);

describe('interview stroke shapes', () => {
  it('always have the same number of points', () => {
    for (const stroke of [
      helixStroke({ halfWidth: 60, amplitude: 20, cycles: 1.3, phase: 0.4 }),
      standingWaveStroke({ halfWidth: 60, amplitude: 10, modes: 3, phase: 1 }),
      ringStroke({ radius: 40, ripple: 3, phase: 2 }),
    ]) {
      expect(pointCount(stroke)).toBe(STROKE_POINTS);
      expect(Array.from(stroke).every(Number.isFinite)).toBe(true);
    }
  });

  it('wraps the helix around the shape: it goes behind it, then in front, every turn', () => {
    const stroke = helixStroke({ halfWidth: 60, amplitude: 30, cycles: 1.5, phase: 0 });
    const depth = zs(stroke);
    const crossings = depth.slice(1).filter((z, i) => Math.sign(z) !== Math.sign(depth[i] ?? 0));
    expect(crossings.length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...depth)).toBeCloseTo(1, 1);
    expect(Math.min(...depth)).toBeCloseTo(-1, 1);
    // De gauche à droite, sur toute la largeur.
    expect(xs(stroke)[0]).toBeCloseTo(-60);
    expect(xs(stroke).at(-1)).toBeCloseTo(60);
  });

  it('keeps the ends of the cord still, and lets it rest flat at phase 0', () => {
    for (const phase of [0.3, 1.2, 2.9]) {
      const stroke = standingWaveStroke({
        halfWidth: 60,
        amplitude: 14,
        modes: 3,
        phase,
        overtone: 4,
        overtonePhase: phase * 1.7,
        y: 5,
      });
      expect(ys(stroke)[0]).toBeCloseTo(5, 5);
      expect(ys(stroke).at(-1)).toBeCloseTo(5, 5);
    }
    const flat = standingWaveStroke({ halfWidth: 60, amplitude: 14, modes: 3, phase: 0 });
    expect(Math.max(...ys(flat).map(Math.abs))).toBeCloseTo(0, 5);
  });

  it('closes the ring around its centre, and ripples its edge', () => {
    const calm = ringStroke({ radius: 40, x: 2, y: -3 });
    const gap = Math.hypot(
      (calm[0] ?? 0) - (calm[calm.length - 3] ?? 0),
      (calm[1] ?? 0) - (calm[calm.length - 2] ?? 0),
    );
    expect(gap).toBeLessThan(1e-3);
    const radii = (stroke: Stroke) =>
      xs(stroke).map((x, i) => Math.hypot(x - 2, (ys(stroke)[i] ?? 0) + 3));
    for (const r of radii(calm)) expect(r).toBeCloseTo(40, 3);

    const rippled = radii(ringStroke({ radius: 40, ripple: 4, lobes: 3, phase: 1, x: 2, y: -3 }));
    expect(Math.max(...rippled) - Math.min(...rippled)).toBeGreaterThan(3);
    expect(Math.max(...rippled)).toBeLessThanOrEqual(44 + 1e-6);
  });
});
